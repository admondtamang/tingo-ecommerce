package checkout

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Error codes specific to checkout (cart problem codes are reused as-is).
const (
	ErrCartEmpty   = "cart_empty"
	ErrCartInvalid = "cart_invalid"
)

// Service places orders.
type Service struct {
	d   app.Deps
	now func() time.Time
}

func NewService(d app.Deps) *Service { return &Service{d: d, now: time.Now} }

func errCartEmpty() *httpx.Error {
	return httpx.New(http.StatusConflict, ErrCartEmpty, "Your cart is empty.")
}

// Place turns the owner's cart (account cart or guest cart) into an order, in
// one transaction. A signed-in owner's order is linked to their account. The
// returned order carries the one-time access key. Business failures are
// *httpx.Error values.
func (s *Service) Place(ctx context.Context, owner cart.Owner, req Request) (Order, error) {
	req.normalize()
	if fields := req.validate(); fields != nil {
		return Order{}, httpx.Validation(fields)
	}

	dbCart, err := cart.Find(ctx, s.d.Q, owner)
	if errors.Is(err, pgx.ErrNoRows) {
		return Order{}, errCartEmpty()
	}
	if err != nil {
		return Order{}, fmt.Errorf("find cart: %w", err)
	}

	tx, err := s.d.Pool.Begin(ctx)
	if err != nil {
		return Order{}, fmt.Errorf("begin checkout: %w", err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }() // no-op after commit
	q := s.d.Q.WithTx(tx)

	// 1. Lock the cart: a second checkout of the same cart waits here and then
	//    finds it deleted.
	locked, err := q.LockCart(ctx, dbCart.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Order{}, errCartEmpty()
	}
	if err != nil {
		return Order{}, fmt.Errorf("lock cart: %w", err)
	}
	now := s.now()
	view, _, err := cart.Load(ctx, q, locked, now)
	if err != nil {
		return Order{}, err
	}
	if len(view.Items) == 0 {
		return Order{}, errCartEmpty()
	}

	// 2. Anything that makes the cart unpurchasable.
	if view.Blocking() {
		return Order{}, &httpx.Error{Status: http.StatusConflict, Code: ErrCartInvalid,
			Message: blockingMessage(view), Cart: view}
	}
	// 3. The shopper attached a coupon that no longer applies: don't silently
	//    charge more than they expect.
	if locked.CouponID.Valid && view.Coupon == nil {
		p := couponProblem(view)
		return Order{}, &httpx.Error{Status: http.StatusConflict, Code: p.Code, Message: p.Message, Cart: view}
	}

	// 4. Take stock. Variants are locked in a global order to avoid deadlocks
	//    between concurrent checkouts.
	items := slices.Clone(view.Items)
	slices.SortFunc(items, func(a, b cart.Item) int { return bytes.Compare(a.VariantID[:], b.VariantID[:]) })
	for _, it := range items {
		n, err := q.DecrementStock(ctx, db.DecrementStockParams{Qty: int32(it.Quantity), ID: it.VariantID})
		if err != nil {
			return Order{}, fmt.Errorf("decrement stock: %w", err)
		}
		if n == 0 {
			_ = tx.Rollback(ctx)
			return Order{}, s.conflictWithFreshCart(ctx, owner, cart.ErrInsufficientStock,
				fmt.Sprintf("%s (%s) just sold out or has fewer units left than your cart holds.", it.Title, it.Size),
				&it.ID)
		}
	}

	// 5. Redeem the coupon.
	var couponCode *string
	if view.Coupon != nil {
		n, err := q.ConsumeCoupon(ctx, locked.CouponID.UUID)
		if err != nil {
			return Order{}, fmt.Errorf("consume coupon: %w", err)
		}
		if n == 0 {
			_ = tx.Rollback(ctx)
			return Order{}, s.conflictWithFreshCart(ctx, owner, cart.ErrCouponExhausted,
				fmt.Sprintf("Coupon %s has just been fully redeemed.", view.Coupon.Code), nil)
		}
		couponCode = &view.Coupon.Code
	}

	// 6. Access key for guests to re-open the order.
	accessKey, accessHash, err := newAccessKey()
	if err != nil {
		return Order{}, err
	}

	// 7. The order, its per-vendor split and price snapshots.
	addr, err := json.Marshal(req.Address)
	if err != nil {
		return Order{}, fmt.Errorf("encode address: %w", err)
	}
	billing, err := json.Marshal(req.billing())
	if err != nil {
		return Order{}, fmt.Errorf("encode billing: %w", err)
	}
	order, err := q.InsertOrder(ctx, db.InsertOrderParams{
		UserID:          uuid.NullUUID{UUID: owner.UserID, Valid: owner.SignedIn()},
		AccessKeyHash:   accessHash,
		Email:           optional(req.Email),
		Phone:           optional(req.Phone),
		CustomerName:    req.Name,
		ShippingAddress: addr,
		BillingAddress:  billing,
		Note:            req.Note,
		CouponCode:      couponCode,
		SubtotalCents:   view.Totals.Subtotal,
		DiscountCents:   view.Totals.Discount,
		ShippingCents:   view.Totals.Shipping,
		TotalCents:      view.Totals.Total,
	})
	if err != nil {
		return Order{}, fmt.Errorf("insert order: %w", err)
	}
	vendorOrderID := make(map[uuid.UUID]uuid.UUID, len(view.Vendors))
	for _, g := range view.Vendors {
		total := g.Subtotal - g.Discount
		vo, err := q.InsertVendorOrder(ctx, db.InsertVendorOrderParams{
			OrderID:         order.ID,
			VendorID:        g.Vendor.ID,
			SubtotalCents:   g.Subtotal,
			DiscountCents:   g.Discount,
			TotalCents:      total,
			CommissionCents: total * int64(g.CommissionBps) / 10000,
		})
		if err != nil {
			return Order{}, fmt.Errorf("insert vendor order: %w", err)
		}
		vendorOrderID[g.Vendor.ID] = vo.ID
	}
	for _, it := range view.Items {
		if err := q.InsertOrderItem(ctx, db.InsertOrderItemParams{
			OrderID:        order.ID,
			VendorOrderID:  vendorOrderID[it.Vendor.ID],
			ProductID:      uuid.NullUUID{UUID: it.ProductID, Valid: true},
			VariantID:      uuid.NullUUID{UUID: it.VariantID, Valid: true},
			Title:          it.Title,
			Sku:            it.SKU,
			Size:           it.Size,
			Color:          it.Color,
			ImageUrl:       it.ImageURL,
			UnitPriceCents: it.UnitPrice,
			Quantity:       int32(it.Quantity),
			LineTotalCents: it.LineTotal,
		}); err != nil {
			return Order{}, fmt.Errorf("insert order item: %w", err)
		}
	}

	// 8. Emails, delivered by the outbox worker. Only to addresses that are set.
	if order.Email != nil {
		if err := enqueue(ctx, q, TopicOrderConfirmation, OrderConfirmationPayload{OrderID: order.ID}); err != nil {
			return Order{}, err
		}
	}
	vendorIDs := make([]uuid.UUID, 0, len(view.Vendors))
	for _, g := range view.Vendors {
		vendorIDs = append(vendorIDs, g.Vendor.ID)
	}
	notify, err := q.ListVendorNotificationEmails(ctx, vendorIDs) // only vendors with an address
	if err != nil {
		return Order{}, fmt.Errorf("vendor emails: %w", err)
	}
	for _, v := range notify {
		if err := enqueue(ctx, q, TopicVendorNewOrder, VendorNewOrderPayload{OrderID: order.ID, VendorID: v.ID}); err != nil {
			return Order{}, err
		}
	}

	// 9. The cart is consumed.
	if err := q.DeleteCart(ctx, locked.ID); err != nil {
		return Order{}, fmt.Errorf("delete cart: %w", err)
	}

	out, err := BuildOrder(ctx, q, order)
	if err != nil {
		return Order{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Order{}, fmt.Errorf("commit checkout: %w", err)
	}
	out.AccessKey = accessKey
	return out, nil
}

func enqueue(ctx context.Context, q *db.Queries, topic string, payload any) error {
	b, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("encode %s payload: %w", topic, err)
	}
	if err := q.EnqueueOutbox(ctx, db.EnqueueOutboxParams{Topic: topic, Payload: b}); err != nil {
		return fmt.Errorf("enqueue %s: %w", topic, err)
	}
	return nil
}

// conflictWithFreshCart builds a 409 carrying the cart as it is now (read
// after the checkout transaction was rolled back), so the client can show
// what changed. If the item has a fresh problem, its message is used.
func (s *Service) conflictWithFreshCart(ctx context.Context, owner cart.Owner, code, message string, itemID *uuid.UUID) error {
	e := &httpx.Error{Status: http.StatusConflict, Code: code, Message: message}
	dbCart, err := cart.Find(ctx, s.d.Q, owner)
	if err != nil {
		s.d.Log.Warn("checkout: reload cart after conflict", "err", err)
		return e
	}
	view, _, err := cart.Load(ctx, s.d.Q, dbCart, s.now())
	if err != nil {
		s.d.Log.Warn("checkout: reload cart after conflict", "err", err)
		return e
	}
	e.Cart = view
	for _, p := range view.Errors {
		if p.Code == code && (itemID == nil || (p.ItemID != nil && *p.ItemID == *itemID)) {
			e.Message = p.Message
			break
		}
	}
	return e
}

// blockingMessage summarises why the cart can't be checked out.
func blockingMessage(view cart.Cart) string {
	for _, p := range view.Errors {
		switch p.Code {
		case cart.ErrInsufficientStock, cart.ErrUnavailable, cart.ErrCODUnavailable:
			if n := countBlocking(view); n > 1 {
				return fmt.Sprintf("%s Please review the %d items flagged in your cart.", p.Message, n)
			}
			return p.Message + " Please review your cart."
		}
	}
	return "Some items in your cart need attention."
}

func countBlocking(view cart.Cart) int {
	n := 0
	for _, p := range view.Errors {
		switch p.Code {
		case cart.ErrInsufficientStock, cart.ErrUnavailable, cart.ErrCODUnavailable:
			n++
		}
	}
	return n
}

// couponProblem returns the calculator's reason for not applying the
// attached coupon.
func couponProblem(view cart.Cart) cart.Problem {
	for _, p := range view.Errors {
		if strings.HasPrefix(p.Code, "coupon_") {
			return p
		}
	}
	return cart.Problem{Code: cart.ErrCouponInvalid, Message: "Your coupon can no longer be applied."}
}
