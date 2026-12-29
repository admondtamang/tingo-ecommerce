package catalog

import "github.com/google/uuid"

// Response shapes; they must match web/lib/types.ts. Money is integer cents.

type VendorRef struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
	Slug string    `json:"slug"`
}

// VendorSummary is one entry of the vendor directory.
type VendorSummary struct {
	ID           uuid.UUID `json:"id"`
	Name         string    `json:"name"`
	Slug         string    `json:"slug"`
	Location     string    `json:"location"`
	Description  string    `json:"description"`
	LogoURL      string    `json:"logo_url"`
	ProductCount int32     `json:"product_count"`
}

// VendorProfile is the head of a vendor page; its products come from
// /store/products?vendor=:slug.
type VendorProfile struct {
	VendorSummary
	BannerURL   string   `json:"banner_url"`
	DispatchSLA string   `json:"dispatch_sla"`
	CODEnabled  bool     `json:"cod_enabled"`
	Theme       string   `json:"theme"`  // classic | gallery: the look of the vendor's own site
	Photos      []string `json:"photos"` // shown by themes that use them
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
	Currency       string    `json:"currency"`
	CompareAtPrice *int64    `json:"compare_at_price"`
	Vendor         VendorRef `json:"vendor"`
	CategorySlugs  []string  `json:"category_slugs"`
}

type Variant struct {
	ID       uuid.UUID `json:"id"`
	Size     string    `json:"size"`
	SKU      string    `json:"sku"`
	InStock  bool      `json:"in_stock"`
	Stock    int32     `json:"stock"`
	ImageURL *string   `json:"image_url"`
}

type ImageRef struct {
	ID  uuid.UUID `json:"id"`
	URL string    `json:"url"`
}

type ProductDetail struct {
	ProductSummary
	Description string        `json:"description"`
	Categories  []CategoryRef `json:"categories"`
	Variants    []Variant     `json:"variants"`
	Images      []ImageRef    `json:"images"`
	CODEligible bool          `json:"cod_eligible"`
}
