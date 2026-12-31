package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"go.mau.fi/libsignal/logger"
)

// The test binary is the program itself when asked, so the whole of it runs: flags, session file, lines, the end.
func TestMain(m *testing.M) {
	if os.Getenv("ZOREL_WHATSAPP_RUN") != "" {
		main()
		return
	}
	os.Exit(m.Run())
}

func run(t *testing.T, input string, args ...string) (string, error) {
	t.Helper()
	cmd := exec.Command(os.Args[0], args...)
	cmd.Env = append(os.Environ(), "ZOREL_WHATSAPP_RUN=1")
	cmd.Stdin = strings.NewReader(input)
	out, err := cmd.Output()
	return string(out), err
}

func TestTheProgramAnswersAndEndsWithItsInput(t *testing.T) {
	out, err := run(t, `{"id":1,"method":"connect","params":{}}`+"\n", "-db", filepath.Join(t.TempDir(), "n.db"))
	want := `{"method":"ready","params":{"protocol":1,"version":"dev","linked":false}}` + "\n" + `{"id":1,"error":{"message":"not_linked"}}` + "\n"
	if err != nil || out != want {
		t.Fatalf("got %q %v", out, err)
	}
	if _, err := run(t, ""); err == nil || err.(*exec.ExitError).ExitCode() != exitUsage {
		t.Fatalf("without a session file: got %v", err)
	}
	if _, err := run(t, "", "-db", t.TempDir()); err == nil || err.(*exec.ExitError).ExitCode() != exitSession {
		t.Fatalf("a folder is not a session: got %v", err)
	}
}

func TestLibrariesCannotPrint(t *testing.T) {
	file, err := os.Create(filepath.Join(t.TempDir(), "out"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	stdout, stderr := os.Stdout, os.Stderr
	defer func() { os.Stdout, os.Stderr = stdout, stderr }()
	os.Stdout, os.Stderr = file, file
	logger.Warning("5511999990000")
	before, _ := file.Stat()
	if before.Size() == 0 {
		t.Fatal("libsignal no longer prints: hush may not be needed")
	}
	hush()
	logger.Warning("5511999990000")
	if after, _ := file.Stat(); after.Size() != before.Size() {
		t.Fatal("libsignal printed")
	}
}
