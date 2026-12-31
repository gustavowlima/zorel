package main

import (
	"bufio"
	"encoding/json"
	"io"
	"sync"
)

const protocolVersion = 1

// A request is a line of text: far above any message, far below what could hurt.
const maxLine = 1 << 20

// code is a failure as the other side reads it: one of these words and nothing else, because an error's own text can
// carry a phone number.
type code string

func (c code) Error() string { return string(c) }

const (
	badRequest   code = "bad_request"   // not a request this program knows, or its parameters are wrong
	notLinked    code = "not_linked"    // no phone is linked, and linking was not asked for
	notConnected code = "not_connected" // not connected now; a send surely did not leave
	refused      code = "refused"       // WhatsApp answered no; a send did not leave
	unconfirmed  code = "unconfirmed"   // no answer: the message may have left or not
	failed       code = "failed"        // anything else
)

type request struct {
	ID     *int64          `json:"id"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params"`
}

type failure struct {
	Message code `json:"message"`
}

type answer struct {
	ID     int64    `json:"id"`
	Result any      `json:"result,omitempty"`
	Error  *failure `json:"error,omitempty"`
}

type event struct {
	Method string `json:"method"`
	Params any    `json:"params"`
}

// writer puts whole lines out, one at a time. When nobody reads, whoever writes waits.
type writer struct {
	mu  sync.Mutex
	enc *json.Encoder
}

func newWriter(w io.Writer) *writer {
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	return &writer{enc: enc}
}

func (w *writer) line(v any) {
	w.mu.Lock()
	defer w.mu.Unlock()
	_ = w.enc.Encode(v) // the other side is gone: stdin closes too, and that ends the program
}

func (w *writer) event(method string, params any) { w.line(event{method, params}) }

// serve answers requests until the input ends. Each runs on its own, so a send waiting for WhatsApp holds nothing else.
func serve(in io.Reader, out *writer, call func(method string, params json.RawMessage) (any, error)) {
	var running sync.WaitGroup
	defer running.Wait()
	lines := bufio.NewScanner(in)
	lines.Buffer(make([]byte, 0, 64*1024), maxLine)
	for lines.Scan() {
		var r request
		if json.Unmarshal(lines.Bytes(), &r) != nil || r.ID == nil {
			continue // nobody to answer
		}
		running.Go(func() { out.line(respond(r, call)) })
	}
}

func respond(r request, call func(string, json.RawMessage) (any, error)) (a answer) {
	a.ID = *r.ID
	defer func() {
		if recover() != nil {
			a.Result, a.Error = nil, &failure{failed}
		}
	}()
	result, err := call(r.Method, r.Params)
	if err != nil {
		c, known := err.(code)
		if !known {
			c = failed
		}
		a.Error = &failure{c}
		return a
	}
	if result == nil {
		result = struct{}{}
	}
	a.Result = result
	return a
}
