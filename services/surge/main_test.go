package main

import (
	"context"
	"fmt"
	"github.com/redis/go-redis/v9"
	"krowd/surge/wire"
	"os"
	"testing"
	"time"
)

func TestRejectInvalidKey(t *testing.T) {
	if _, err := keys(&wire.Ticket{Scope: "a", Event: "}", Account: "a", Lease: "b"}); err == nil {
		t.Fatal("accepted a hash tag")
	}
}
func TestSharedQueue(t *testing.T) {
	url := os.Getenv("TEST_REDIS_URL")
	if url == "" {
		t.Skip("set TEST_REDIS_URL for integration tests")
	}
	opt, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	db := redis.NewClient(opt)
	defer db.Close()
	ctx := context.Background()
	event := fmt.Sprint(time.Now().UnixNano())
	ticket := func(id string) *wire.Ticket { return &wire.Ticket{Scope: "test", Event: event, Account: id, Lease: id} }
	poll := func(id string, want int) {
		x := ticket(id)
		k, _ := keys(x)
		n, err := enter.Run(ctx, db, k, id, id, 1).Int()
		if err != nil || n != want {
			t.Fatalf("account %s: %d, %v; wanted %d", id, n, err, want)
		}
	}
	poll("a", 0)
	poll("a", 0)
	poll("b", 1)
	poll("c", 2)
	poll("b", 1)
	other := room{db: db, slots: 1}
	if _, err := other.Release(ctx, ticket("a")); err != nil {
		t.Fatal(err)
	}
	poll("c", 2)
	poll("b", 0)
	k, _ := keys(ticket("b"))
	db.ZAdd(ctx, k[2], redis.Z{Member: "b", Score: 1})
	poll("c", 0)
	poll("d", 1)
	db.ZAdd(ctx, k[1], redis.Z{Member: "d", Score: 1})
	poll("e", 1)
}
