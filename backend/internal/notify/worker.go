// Package notify delivers outbox events (order emails).
package notify

import (
	"context"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
)

// Run processes the outbox until ctx is cancelled. (Stub: implemented in step 2.)
func Run(ctx context.Context, d app.Deps) error {
	<-ctx.Done()
	return nil
}
