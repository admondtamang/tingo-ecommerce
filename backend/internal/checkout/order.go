package checkout

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/google/uuid"
)

// Outbox topics written by checkout and delivered by the notify worker.
const (
	TopicOrderConfirmation = "email.order_confirmation"
	TopicVendorNewOrder    = "email.vendor_new_order"
	TopicPackageStatus     = "email.package_status"
)

// EmailSuperseded is the outbox error of an email that was dropped because the
// package changed before it could be sent.
const EmailSuperseded = "superseded"

// OrderConfirmationPayload is the outbox payload of TopicOrderConfirmation.
type OrderConfirmationPayload struct {
	OrderID uuid.UUID `json:"order_id"`
	Site    string    `json:"site,omitempty"` // where the email's order link points; "" = STORE_URL
}

// VendorNewOrderPayload is the outbox payload of TopicVendorNewOrder.
type VendorNewOrderPayload struct {
	OrderID  uuid.UUID `json:"order_id"`
	VendorID uuid.UUID `json:"vendor_id"`
}

// PackageStatusPayload is the outbox payload of TopicPackageStatus. Status is
// what the email says; the worker drops it when the package has moved on.
type PackageStatusPayload struct {
	OrderID  uuid.UUID `json:"order_id"`
	VendorID uuid.UUID `json:"vendor_id"`
	Status   string    `json:"status"`
}

// EnqueuePackageStatus queues the shopper's email about one package, if the
// order has an address. q is the transaction that changes the package.
func EnqueuePackageStatus(ctx context.Context, q *db.Queries, vo db.VendorOrder, status string) error {
	o, err := q.GetOrderByID(ctx, vo.OrderID)
	if err != nil {
		return fmt.Errorf("get order: %w", err)
	}
	if o.Email == nil {
		return nil
	}
	if o.ApiClientID.Valid { // placed on another website: its switch decides
		cl, err := q.GetApiClient(ctx, o.ApiClientID.UUID)
		if err != nil {
			return fmt.Errorf("get api client: %w", err)
		}
		if !cl.EmailCustomer {
			return nil
		}
	}
	return enqueue(ctx, q, TopicPackageStatus, PackageStatusPayload{OrderID: vo.OrderID, VendorID: vo.VendorID, Status: status})
}

// Payment statuses (Order.payment_status in web/lib/types.ts).
const (
	PaymentPendingCollection = "pending_collection"
	PaymentCollected         = "collected"
)

// ── Response shapes (must match Order / OrderItem in web/lib/types.ts) ──

type OrderItem struct {
	Title     string         `json:"title"`
	ImageURL  string         `json:"image_url"`
	Color     string         `json:"color"`
	Size      string         `json:"size"`
	SKU       string         `json:"sku"`
	Quantity  int32          `json:"quantity"`
	UnitPrice int64          `json:"unit_price"`
	LineTotal int64          `json:"line_total"`
	Vendor    cart.VendorRef `json:"vendor"`
}

type VendorOrder struct {
	ID       uuid.UUID          `json:"id"`
	Vendor   cart.VendorRef     `json:"vendor"`
	Status   string             `json:"status"`
	Shipping int64              `json:"shipping"`
	Total    int64              `json:"total"`
	Tracking *shipping.Tracking `json:"tracking"` // nil: no tracking number
}

type Order struct {
	Number          string          `json:"number"`
	Email           *string         `json:"email"`
	Phone           *string         `json:"phone"`
	CustomerName    string          `json:"customer_name"`
	ShippingAddress address.Address `json:"shipping_address"`
	BillingAddress  cart.Billing    `json:"billing_address"`
	ShippingMethod  string          `json:"shipping_method"`
	DeliveryArea    *string         `json:"delivery_area"` // nil: the fee did not depend on it
	Note            string          `json:"note"`
	PaymentMethod   string          `json:"payment_method"`
	PaymentStatus   string          `json:"payment_status"`
	CouponCode      *string         `json:"coupon_code"`
	Totals          cart.Totals     `json:"totals"`
	Items           []OrderItem     `json:"items"`
	VendorOrders    []VendorOrder   `json:"vendor_orders"`
	CreatedAt       time.Time       `json:"created_at"`
	// AccessKey is returned exactly once, by checkout.
	AccessKey string `json:"access_key,omitempty"`
}

// BuildOrder assembles the API view of a stored order. q may be bound to a
// transaction (checkout reads its own writes) or to the pool.
func BuildOrder(ctx context.Context, q *db.Queries, o db.Order) (Order, error) {
	vos, err := q.ListVendorOrdersForOrder(ctx, o.ID)
	if err != nil {
		return Order{}, fmt.Errorf("list vendor orders: %w", err)
	}
	rows, err := q.ListOrderItems(ctx, o.ID)
	if err != nil {
		return Order{}, fmt.Errorf("list order items: %w", err)
	}
	var addr address.Address
	if err := json.Unmarshal(o.ShippingAddress, &addr); err != nil {
		return Order{}, fmt.Errorf("decode shipping address: %w", err)
	}
	var billing cart.Billing
	if err := json.Unmarshal(o.BillingAddress, &billing); err != nil {
		return Order{}, fmt.Errorf("decode billing address: %w", err)
	}

	vendorByVO := make(map[uuid.UUID]cart.VendorRef, len(vos))
	out := Order{
		Number:          o.Number,
		Email:           o.Email,
		Phone:           o.Phone,
		CustomerName:    o.CustomerName,
		ShippingAddress: addr,
		BillingAddress:  billing,
		ShippingMethod:  o.ShippingMethod,
		DeliveryArea:    o.DeliveryArea,
		Note:            o.Note,
		PaymentMethod:   o.PaymentMethod,
		CouponCode:      o.CouponCode,
		Totals: cart.Totals{
			Subtotal: o.SubtotalCents,
			Discount: o.DiscountCents,
			Shipping: o.ShippingCents,
			Total:    o.TotalCents,
			Currency: o.Currency,
		},
		Items:        make([]OrderItem, 0, len(rows)),
		VendorOrders: make([]VendorOrder, 0, len(vos)),
		CreatedAt:    o.CreatedAt,
	}
	for _, vo := range vos {
		ref := cart.VendorRef{ID: vo.VendorID, Name: vo.VendorName}
		vendorByVO[vo.ID] = ref
		tracking, err := shipping.NewTracking(vo.TrackingCarrier, vo.TrackingNumber, vo.Tracking)
		if err != nil {
			return Order{}, err
		}
		out.VendorOrders = append(out.VendorOrders, VendorOrder{ID: vo.ID, Vendor: ref, Status: vo.Status, Shipping: vo.ShippingCents, Total: vo.TotalCents, Tracking: tracking})
	}
	for _, it := range rows {
		out.Items = append(out.Items, OrderItem{
			Title: it.Title, ImageURL: it.ImageUrl, Color: it.Color, Size: it.Size, SKU: it.Sku,
			Quantity: it.Quantity, UnitPrice: it.UnitPriceCents, LineTotal: it.LineTotalCents,
			Vendor: vendorByVO[it.VendorOrderID],
		})
	}
	out.PaymentStatus = paymentStatus(out.VendorOrders)
	return out, nil
}

// paymentStatus is "collected" once every live (non-cancelled) package has
// been paid for in cash, otherwise "pending_collection".
func paymentStatus(vos []VendorOrder) string {
	live := 0
	for _, vo := range vos {
		switch vo.Status {
		case "cancelled":
			continue
		case "collected":
			live++
		default:
			return PaymentPendingCollection
		}
	}
	if live == 0 {
		return PaymentPendingCollection
	}
	return PaymentCollected
}

// newAccessKey returns a random order access key and the hash that is stored.
func newAccessKey() (raw string, hash []byte, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, fmt.Errorf("generate access key: %w", err)
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, hashAccessKey(raw), nil
}

// apiAccessKey is the access key of an order placed through /v1. It comes from
// the cart token, so the same checkout sent again can be given the same key
// without storing it.
func apiAccessKey(cartToken string) (raw string, hash []byte) {
	mac := hmac.New(sha256.New, []byte(cartToken))
	mac.Write([]byte("order access key"))
	raw = base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return raw, hashAccessKey(raw)
}

func hashAccessKey(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}
