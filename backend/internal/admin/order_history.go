package admin

import (
	"cmp"
	"fmt"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

// Kinds of order_events rows.
const (
	eventStatus   = "status"
	eventTracking = "tracking"
	eventNote     = "note"
)

// addEvent records what the signed-in user did to a package. q is the
// transaction of the change itself, so neither exists without the other.
func addEvent(c echo.Context, q *db.Queries, vendorOrderID uuid.UUID, kind, was, value string) error {
	u := currentUser(c)
	if err := q.InsertOrderEvent(c.Request().Context(), db.InsertOrderEventParams{
		VendorOrderID: vendorOrderID, Kind: kind, Was: was, Value: value,
		ActorID: uuid.NullUUID{UUID: u.ID, Valid: true}, ActorName: cmp.Or(u.Name, u.Email), ByAdmin: u.IsSuperAdmin,
	}); err != nil {
		return fmt.Errorf("insert order event: %w", err)
	}
	return nil
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
