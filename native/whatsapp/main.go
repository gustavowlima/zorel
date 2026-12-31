// zorel-whatsapp keeps one WhatsApp number linked and speaks JSON lines on stdin and stdout (PROTOCOL.md).
// It connects, sends and receives. Who may be answered, when and how often is decided by the program that starts it.
package main

import (
	"flag"
	"fmt"
	"os"
)

// Set by the build (-ldflags "-X main.version=…").
var version = "dev"

const (
	exitUsage   = 2
	exitSession = 3
)

func main() {
	db := flag.String("db", "", "the session file; made when missing")
	showVersion := flag.Bool("version", false, "print the version and stop")
	flag.Parse()
	if *showVersion {
		fmt.Println(version)
		return
	}
	if *db == "" || flag.NArg() > 0 {
		fmt.Fprintln(os.Stderr, "usage: zorel-whatsapp -db <session file>")
		os.Exit(exitUsage)
	}
	stdout, stderr := os.Stdout, os.Stderr
	hush()
	out := newWriter(stdout)
	s, err := openSession(*db, out)
	if err != nil {
		fmt.Fprintln(stderr, "the session file could not be opened")
		os.Exit(exitSession)
	}
	out.event("ready", ready{Protocol: protocolVersion, Version: version, Linked: s.linked()})
	serve(os.Stdin, out, s.call)
	s.close()
}

// hush leaves stdout and stderr to this file alone. libsignal prints its warnings to stdout, where they would land
// between the lines of the protocol, with what they say about a contact.
func hush() {
	null, err := os.OpenFile(os.DevNull, os.O_WRONLY, 0)
	if err != nil {
		os.Exit(exitSession)
	}
	os.Stdout, os.Stderr = null, null
}
