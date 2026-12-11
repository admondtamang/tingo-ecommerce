// Package dbfs embeds SQL migrations and seed data into the binary.
package dbfs

import "embed"

//go:embed migrations/*.sql
var Migrations embed.FS

//go:embed seed.sql
var Seed string
