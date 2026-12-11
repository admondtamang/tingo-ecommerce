# syntax=docker/dockerfile:1
# TINGO API + worker: one static binary, run with a subcommand (api | worker | migrate | create-admin).

FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/tingo ./cmd/tingo

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/tingo /tingo
ENV APP_ENV=production HTTP_ADDR=:8080
USER nonroot:nonroot
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 CMD ["/tingo", "healthcheck"]
ENTRYPOINT ["/tingo"]
CMD ["api"]
