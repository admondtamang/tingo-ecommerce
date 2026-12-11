# TINGO — common commands. Run `make help`.
.PHONY: help infra migrate seed api web dev gen check check-backend check-web images

DATABASE_URL ?= postgres://postgres:postgres@localhost:5432/tingo?sslmode=disable
export DATABASE_URL
# Tests create a throwaway database per package through this admin connection.
TEST_DATABASE_URL ?= postgres://postgres:postgres@localhost:5432/postgres?sslmode=disable
export TEST_DATABASE_URL

help: ## Show commands
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

infra: ## Start Postgres + Mailpit (http://localhost:8025)
	docker compose up -d

migrate: ## Apply DB migrations
	cd backend && go run ./cmd/tingo migrate

seed: ## Reset DB to demo data
	cd backend && go run ./cmd/tingo seed

api: ## Run API + worker (emails, cart cleanup) on :8080, dev sign-in on
	cd backend && go run ./cmd/tingo dev

web: ## Run storefront on :3000
	cd web && npm run dev

gen: ## Regenerate sqlc code + Next route types
	cd backend && sqlc generate
	cd web && npx next typegen

check: check-backend check-web ## Everything CI runs

check-backend:
	cd backend && sqlc diff && test -z "$$(gofmt -l .)" && go vet ./... && go test ./... -count=1 -race

check-web:
	cd web && npm run lint && npx next typegen && npx tsc --noEmit && npm run build

images: ## Build the production images locally (deploy/compose.yml)
	cd deploy && docker compose build
