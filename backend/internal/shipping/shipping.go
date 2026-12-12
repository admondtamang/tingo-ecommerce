// Package shipping prices delivery: UPS rates (live, see ups.go) and the
// package each vendor's share of a cart ships in. See docs/plans/I-shipping.md.
package shipping

import (
	"context"
	"errors"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
)

// Package is one box, in grams and millimetres.
type Package struct {
	WeightG  int64 `json:"weight_g"`
	LengthMM int64 `json:"length_mm"`
	WidthMM  int64 `json:"width_mm"`
	HeightMM int64 `json:"height_mm"`
}

// Item is one cart line as the packer sees it. Nil weight or dimensions mean
// the vendor didn't set them: the standard package fills the gap.
type Item struct {
	WeightG                     *int32
	LengthMM, WidthMM, HeightMM *int32
	Quantity                    int
	FreeShipping                bool
}

// BuildPackage packs one vendor's items into one box: weights add up; the box
// is the longest length × the widest width × the heights stacked. Free-shipping
// items are left out. standard[i] reports that item i used the standard
// package for a missing weight or size. ok is false when nothing needs shipping.
//
// shortcut: one stacked box per vendor is an estimate; use real box sizes
// (per vendor or per product) if quotes turn out too high or too low.
func BuildPackage(items []Item, std Package) (pkg Package, standard []bool, ok bool) {
	standard = make([]bool, len(items))
	for i, it := range items {
		if it.FreeShipping || it.Quantity <= 0 {
			continue
		}
		ok = true
		w, l, wd, h := std.WeightG, std.LengthMM, std.WidthMM, std.HeightMM
		if it.WeightG != nil {
			w = int64(*it.WeightG)
		} else {
			standard[i] = true
		}
		if it.LengthMM != nil && it.WidthMM != nil && it.HeightMM != nil {
			l, wd, h = int64(*it.LengthMM), int64(*it.WidthMM), int64(*it.HeightMM)
		} else {
			standard[i] = true
		}
		q := int64(it.Quantity)
		pkg.WeightG += w * q
		pkg.LengthMM = max(pkg.LengthMM, l)
		pkg.WidthMM = max(pkg.WidthMM, wd)
		pkg.HeightMM += h * q
	}
	return pkg, standard, ok
}

// Rater quotes one package from one address to another, in cents (USD).
type Rater interface {
	Rate(ctx context.Context, from, to address.Address, shipperName string, pkg Package) (int64, error)
}

// ErrNotConfigured: UPS credentials are missing, so UPS is not offered.
var ErrNotConfigured = errors.New("ups not configured")
