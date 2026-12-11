package catalog

import "github.com/google/uuid"

// Response shapes; they must match web/lib/types.ts. Money is integer cents.

type VendorRef struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

type Category struct {
	ID         uuid.UUID `json:"id"`
	Name       string    `json:"name"`
	Slug       string    `json:"slug"`
	ParentSlug *string   `json:"parent_slug"`
}

type CategoryRef struct {
	Name string `json:"name"`
	Slug string `json:"slug"`
}

type ProductSummary struct {
	ID             uuid.UUID `json:"id"`
	Slug           string    `json:"slug"`
	Title          string    `json:"title"`
	Summary        string    `json:"summary"`
	Color          string    `json:"color"`
	ImageURL       string    `json:"image_url"`
	Price          int64     `json:"price"`
	CompareAtPrice *int64    `json:"compare_at_price"`
	Vendor         VendorRef `json:"vendor"`
	CategorySlugs  []string  `json:"category_slugs"`
}

type Variant struct {
	ID      uuid.UUID `json:"id"`
	Size    string    `json:"size"`
	SKU     string    `json:"sku"`
	InStock bool      `json:"in_stock"`
	Stock   int32     `json:"stock"`
}

type ProductDetail struct {
	ProductSummary
	Description string        `json:"description"`
	Categories  []CategoryRef `json:"categories"`
	Variants    []Variant     `json:"variants"`
	CODEligible bool          `json:"cod_eligible"`
}
