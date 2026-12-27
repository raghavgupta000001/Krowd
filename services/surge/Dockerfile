FROM golang:1.25-alpine AS build
WORKDIR /build
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -o /surge .
FROM scratch
COPY --from=build /surge /surge
USER 65532
ENTRYPOINT ["/surge"]
