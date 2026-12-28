// Package app holds the dependencies shared by every module.
package app

import (
	"log/slog"

	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/storage"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Deps struct {
	Cfg     config.Config
	Pool    *pgxpool.Pool
	Q       *db.Queries
	Log     *slog.Logger
	Storage *storage.Client // nil when S3 is not configured
}
