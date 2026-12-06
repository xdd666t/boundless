package persistence

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/xdd666t/boundless/backend/internal/core/contract"
)

func TestAtomicWriteFile(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "config.json")
	if err := AtomicWriteFile(target, []byte(`{"ok":true}`), 0o600); err != nil {
		t.Fatalf("AtomicWriteFile failed: %v", err)
	}
	raw, err := os.ReadFile(target)
	if err != nil || string(raw) != `{"ok":true}` {
		t.Fatalf("unexpected content: %q, err=%v", string(raw), err)
	}
}

func TestStoreTraceNamespaceRegistrationAndPersistence(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "boundless.db")
	store, err := OpenStore(dbPath)
	if err != nil {
		t.Fatalf("OpenStore failed: %v", err)
	}

	if badErr := store.RegisterTraceNamespace(contract.TraceNamespace{
		Prefix:   "demo",
		Defaults: map[string]string{"other.key": "1"},
	}); badErr == nil {
		t.Fatal("expected mismatched prefix registration to fail")
	}

	if err = store.RegisterTraceNamespace(contract.TraceNamespace{
		Prefix: "demo",
		Defaults: map[string]string{
			"demo.saved": "default",
			"demo.dir":   "",
		},
		NonPortableKeys: []string{"demo.dir"},
	}); err != nil {
		t.Fatalf("RegisterTraceNamespace failed: %v", err)
	}

	snap, err := store.WriteTraceBatch(context.Background(), map[string]string{
		"demo.saved":          "updated",
		"unknown.ignored_key": "hack",
	}, 2000)
	if err != nil {
		t.Fatalf("WriteTraceBatch failed: %v", err)
	}
	if snap["demo.saved"] != "updated" {
		t.Fatalf("expected updated value, got %#v", snap)
	}
	if _, exists := snap["unknown.ignored_key"]; exists {
		t.Fatal("unknown key should not enter OperationTrace")
	}
	if !store.IsNonPortableTraceKey("demo.dir") {
		t.Fatal("expected demo.dir to be marked non-portable")
	}
	if err = store.Close(); err != nil {
		t.Fatalf("Close failed: %v", err)
	}

	reopened, err := OpenStore(dbPath)
	if err != nil {
		t.Fatalf("Reopen failed: %v", err)
	}
	defer reopened.Close()
	if err = reopened.RegisterTraceNamespace(contract.TraceNamespace{
		Prefix:   "demo",
		Defaults: map[string]string{"demo.saved": "default"},
	}); err != nil {
		t.Fatalf("re-register failed: %v", err)
	}
	if reopened.ReadTrace("demo.saved") != "updated" {
		t.Fatalf("persisted trace not restored: %q", reopened.ReadTrace("demo.saved"))
	}
}
