package cart

import (
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/google/uuid"
)

// Shipping methods (carts.shipping_method, orders.shipping_method).
const (
	MethodCOD = "cod"
	MethodUPS = "ups"
)

// Delivery areas (carts.delivery_area, orders.delivery_area), for vendors with vendors.outside_valley_fee_cents.
const (
	AreaInsideValley  = "inside_valley"
	AreaOutsideValley = "outside_valley"
)

// ChooseArea is the message for a missing or unknown area (cart and checkout).
const ChooseArea = "Choose inside or outside Kathmandu Valley."

// UPSService is the only UPS service offered for now (code 03).
const UPSService = "UPS Ground"

// Reasons an option is unavailable (ShippingOption.reason in web/lib/types.ts).
const (
	ReasonCODUnavailable = "cod_unavailable"
	ReasonVendorCODOnly  = "vendor_cod_only"
	ReasonNoShipFrom     = "no_ship_from"
	ReasonAddressNeeded  = "address_needed"
	ReasonUPSError       = "ups_error"
)

// WarnStandardPackage: a product has no weight or size, so the standard package was used.
const WarnStandardPackage = "standard_package"

type VendorShipping struct {
	VendorID uuid.UUID `json:"vendor_id"`
	Cents    int64     `json:"cents"`
}

type ShippingWarning struct {
	Code      string    `json:"code"`
	ProductID uuid.UUID `json:"product_id"`
	Title     string    `json:"title"`
}

type ShippingOption struct {
	Method    string            `json:"method"`
	Area      string            `json:"area,omitempty"` // set when the price depends on it: then COD is listed once per area
	Available bool              `json:"available"`
	Reason    string            `json:"reason,omitempty"`
	Total     int64             `json:"total"`
	Service   string            `json:"service,omitempty"`
	Vendors   []VendorShipping  `json:"vendors"`
	Warnings  []ShippingWarning `json:"warnings,omitempty"`
}

// Shipping is the cart's delivery choice: the method in use and every option.
type Shipping struct {
	Method  string           `json:"method"`
	Area    *string          `json:"area"` // nil: not picked, or no option has areas
	Options []ShippingOption `json:"options"`
}

// Quote is a UPS quote for a cart: cents per vendor.
type Quote struct {
	Cents  map[uuid.UUID]int64
	Failed bool // UPS answered with an error, or no fresh quote is at hand
}

// vendorPackage is one vendor's box (ok=false: everything ships free).
type vendorPackage struct {
	VendorID   uuid.UUID
	VendorName string
	ShipFrom   uuid.UUID
	Pkg        shipping.Package
	OK         bool
}

// upsPlan decides whether UPS can quote this cart and, if so, builds one
// package per vendor. reason is "" when UPS can be asked. Pure.
func upsPlan(lines []db.ListCartLinesRow, cust Customer, std shipping.Package) (reason string, pkgs []vendorPackage, warnings []ShippingWarning) {
	byVendor := map[uuid.UUID][]shipping.Item{}
	var order []uuid.UUID
	names := map[uuid.UUID]string{}
	from := map[uuid.UUID]uuid.NullUUID{}
	var lineIdx = map[uuid.UUID][]db.ListCartLinesRow{}
	for _, l := range lines {
		switch {
		case l.VendorShippingCarrier != shipping.CarrierUPS:
			reason = ReasonVendorCODOnly
		case !l.ShipFromAddressID.Valid && reason == "":
			reason = ReasonNoShipFrom
		}
		if _, ok := byVendor[l.VendorID]; !ok {
			order = append(order, l.VendorID)
		}
		byVendor[l.VendorID] = append(byVendor[l.VendorID], shipping.Item{
			WeightG: l.WeightG, LengthMM: l.LengthMm, WidthMM: l.WidthMm, HeightMM: l.HeightMm,
			Quantity: int(l.Quantity), FreeShipping: l.FreeShipping,
		})
		lineIdx[l.VendorID] = append(lineIdx[l.VendorID], l)
		names[l.VendorID] = l.VendorName
		from[l.VendorID] = l.ShipFromAddressID
	}
	if reason == "" && (cust.Address == nil || cust.Address.Validate("") != nil) {
		reason = ReasonAddressNeeded
	}
	seen := map[uuid.UUID]bool{}
	for _, id := range order {
		pkg, standard, ok := shipping.BuildPackage(byVendor[id], std)
		pkgs = append(pkgs, vendorPackage{VendorID: id, VendorName: names[id], ShipFrom: from[id].UUID, Pkg: pkg, OK: ok})
		for i, isStd := range standard {
			l := lineIdx[id][i]
			if isStd && !seen[l.ProductID] {
				seen[l.ProductID] = true
				warnings = append(warnings, ShippingWarning{Code: WarnStandardPackage, ProductID: l.ProductID, Title: l.Title})
			}
		}
	}
	return reason, pkgs, warnings
}

// shippingOptions builds the COD option (one per area, inside first, when a
// vendor charges another fee outside Kathmandu Valley) and, when UPS is
// configured (ups non-nil), the UPS option. Pure.
func shippingOptions(in Input) []ShippingOption {
	cod := ShippingOption{Method: MethodCOD, Available: true, Vendors: []VendorShipping{}}
	outside := ShippingOption{Method: MethodCOD, Area: AreaOutsideValley, Vendors: []VendorShipping{}}
	areas := false
	fee := map[uuid.UUID]bool{}
	for _, l := range in.Lines {
		if !l.CodEligible || !l.VendorCodEnabled {
			cod.Available, cod.Reason = false, ReasonCODUnavailable
		}
		if !fee[l.VendorID] {
			fee[l.VendorID] = true
			cod.Vendors = append(cod.Vendors, VendorShipping{VendorID: l.VendorID, Cents: l.CodFeeCents})
			cod.Total += l.CodFeeCents
			cents := l.CodFeeCents // one fee: the same in both areas
			if l.OutsideValleyFeeCents != nil {
				cents, areas = *l.OutsideValleyFeeCents, true
			}
			outside.Vendors = append(outside.Vendors, VendorShipping{VendorID: l.VendorID, Cents: cents})
			outside.Total += cents
		}
	}
	opts := []ShippingOption{cod}
	if areas {
		opts[0].Area = AreaInsideValley
		outside.Available, outside.Reason = cod.Available, cod.Reason
		opts = append(opts, outside)
	}
	if in.UPS == nil {
		return opts
	}

	reason, pkgs, warnings := upsPlan(in.Lines, in.Customer, in.Std)
	ups := ShippingOption{Method: MethodUPS, Service: UPSService, Vendors: []VendorShipping{}, Warnings: warnings}
	if reason == "" && in.UPS.Failed {
		reason = ReasonUPSError
	}
	if reason != "" {
		ups.Reason = reason
		return append(opts, ups)
	}
	ups.Available = true
	for _, p := range pkgs {
		cents := in.UPS.Cents[p.VendorID]
		ups.Vendors = append(ups.Vendors, VendorShipping{VendorID: p.VendorID, Cents: cents})
		ups.Total += cents
	}
	return append(opts, ups)
}
