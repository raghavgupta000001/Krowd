// Internal gRPC service. Only authenticated Krowd API replicas issue tickets.
package main

import (
	"context"
	_ "embed"
	"log"
	"net"
	"os"
	"os/signal"
	"regexp"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"krowd/surge/wire"
)

//go:embed queue.lua
var script string
var enter = redis.NewScript(script)
var safe = regexp.MustCompile("^[a-z0-9_-]{1,64}$")

type room struct {
	wire.UnimplementedWaitingRoomServer
	db    *redis.Client
	slots int
}

func keys(t *wire.Ticket) ([]string, error) {
	for _, value := range []string{t.Scope, t.Event, t.Account, t.Lease} {
		if !safe.MatchString(value) {
			return nil, status.Error(codes.InvalidArgument, "invalid ticket")
		}
	}
	base := "krowd:" + t.Scope + ":{" + t.Event + "}:surge:"
	return []string{base + "queue", base + "expiry", base + "active", base + "seq", base + "bucket:" + t.Account}, nil
}

func (s *room) Enter(ctx context.Context, t *wire.Ticket) (*wire.Decision, error) {
	k, err := keys(t)
	if err != nil {
		return nil, err
	}
	until := time.Now().Add(700 * time.Millisecond)
	for {
		n, err := enter.Run(ctx, s.db, k, t.Account, t.Lease, s.slots).Int()
		if err != nil {
			return nil, status.Error(codes.Unavailable, "queue unavailable")
		}
		if n == 0 {
			return &wire.Decision{Admitted: true}, nil
		}
		if n < 0 {
			return &wire.Decision{RetrySeconds: uint32(-n)}, nil
		}
		if n > 64 || time.Now().After(until) {
			return &wire.Decision{Position: uint32(n), RetrySeconds: 1}, nil
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(60 * time.Millisecond):
		}
	}
}
func (s *room) Release(ctx context.Context, t *wire.Ticket) (*wire.Decision, error) {
	k, err := keys(t)
	if err != nil {
		return nil, err
	}
	if err = s.db.ZRem(ctx, k[2], t.Lease).Err(); err != nil {
		return nil, status.Error(codes.Unavailable, "release failed")
	}
	return &wire.Decision{}, nil
}
func main() {
	opts, err := redis.ParseURL(os.Getenv("REDIS_URL"))
	if err != nil {
		log.Fatal("set REDIS_URL")
	}
	opts.MaxRetries = -1
	db := redis.NewClient(opts)
	defer db.Close()
	addr := os.Getenv("LISTEN")
	if addr == "" {
		addr = "127.0.0.1:50051"
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatal(err)
	}
	options, closeTracing := tracing()
	defer closeTracing()
	server := grpc.NewServer(append(options, grpc.MaxRecvMsgSize(1024), grpc.MaxConcurrentStreams(512))...)
	wire.RegisterWaitingRoomServer(server, &room{db: db, slots: 16})
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	go func() { <-ctx.Done(); server.GracefulStop() }()
	log.Print("Surge listening on ", addr)
	if err := server.Serve(listener); err != nil {
		log.Fatal(err)
	}
}
