package imagehash

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"
)

func pngBytes(t *testing.T, w, h int, fn func(x, y int) uint8) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			v := fn(x, y)
			img.Set(x, y, color.RGBA{R: v, G: v, B: v, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func TestSniffFormats(t *testing.T) {
	jpeg := append([]byte{0xff, 0xd8, 0xff, 0xe0}, make([]byte, 8)...)
	pngSig := append([]byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}, make([]byte, 4)...)
	webp := append([]byte("RIFF\x00\x00\x00\x00WEBP"), make([]byte, 4)...)
	cases := []struct {
		name string
		buf  []byte
		want string
	}{
		{"jpeg", jpeg, "jpeg"},
		{"png", pngSig, "png"},
		{"webp", webp, "webp"},
		{"gif not supported", append([]byte("GIF89a"), make([]byte, 10)...), ""},
		{"text", []byte("not an image at all"), ""},
		{"too short", []byte{0xff, 0xd8, 0xff}, ""},
		{"empty", nil, ""},
	}
	for _, c := range cases {
		if got := Sniff(c.buf); got != c.want {
			t.Fatalf("%s: Sniff=%q want %q", c.name, got, c.want)
		}
	}
}

func TestDHashDeterministic(t *testing.T) {
	img := pngBytes(t, 32, 32, func(x, y int) uint8 { return uint8((x * 8) % 256) })
	h1, hex1, err := DHash(img)
	if err != nil {
		t.Fatalf("DHash: %v", err)
	}
	if len(h1) != 8 || len(hex1) != 16 {
		t.Fatalf("dHash 应为 8 字节/16 hex，实际 %d/%d", len(h1), len(hex1))
	}
	h2, hex2, err := DHash(img)
	if err != nil || hex1 != hex2 {
		t.Fatalf("同一图片两次哈希应一致: %s vs %s (%v)", hex1, hex2, err)
	}
	if d := Hamming(h1, h2); d != 0 {
		t.Fatalf("同图汉明距离应为 0，实际 %d", d)
	}
}

func TestDHashDifferentImages(t *testing.T) {
	grad := pngBytes(t, 32, 32, func(x, y int) uint8 { return uint8(x * 8) })
	inv := pngBytes(t, 32, 32, func(x, y int) uint8 { return uint8(255 - x*8) })
	a, _, err := DHash(grad)
	if err != nil {
		t.Fatalf("grad: %v", err)
	}
	b, _, err := DHash(inv)
	if err != nil {
		t.Fatalf("inv: %v", err)
	}
	if Hamming(a, b) == 0 {
		t.Fatal("方向相反的渐变图 dHash 不应相同")
	}
}

func TestDHashInvalidBytes(t *testing.T) {
	if _, _, err := DHash([]byte("not an image")); err == nil {
		t.Fatal("非图片字节应返回错误")
	}
}

func TestHammingBitCount(t *testing.T) {
	cases := []struct {
		a, b []byte
		want int
	}{
		{[]byte{0x00}, []byte{0x00}, 0},
		{[]byte{0x00}, []byte{0xff}, 8},
		{[]byte{0x01, 0x80}, []byte{0x00, 0x00}, 2},
		{[]byte{0xaa, 0x55}, []byte{0x55, 0xaa}, 16},
	}
	for _, c := range cases {
		if got := Hamming(c.a, c.b); got != c.want {
			t.Fatalf("Hamming(%x,%x)=%d want %d", c.a, c.b, got, c.want)
		}
	}
}
