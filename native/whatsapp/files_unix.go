//go:build !windows

package main

import "syscall"

// privateFiles: what SQLite puts beside the session file (its journal) is the person's alone too.
func privateFiles() { syscall.Umask(0o077) }
