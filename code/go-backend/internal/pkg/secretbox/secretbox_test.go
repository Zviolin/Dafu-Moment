package secretbox

import (
	"encoding/base64"
	"strings"
	"testing"
)

func TestEncryptDecryptRoundTrip(t *testing.T) {
	b := New("", "jwt-secret")
	cases := []string{"sk-test-1234567890abcdef", "短密钥", "with spaces & symbols !@#$%^&*()", strings.Repeat("k", 500)}
	for _, plain := range cases {
		cipher, err := b.Encrypt(plain)
		if err != nil {
			t.Fatalf("Encrypt(%q): %v", plain, err)
		}
		if cipher == plain || strings.Contains(cipher, plain) {
			t.Fatalf("密文不应包含明文: %q", cipher)
		}
		if got := b.Decrypt(cipher); got != plain {
			t.Fatalf("Decrypt=%q want %q", got, plain)
		}
	}
}

func TestEncryptEmptyPlain(t *testing.T) {
	b := New("enc-key", "jwt")
	cipher, err := b.Encrypt("")
	if err != nil || cipher == "" {
		t.Fatalf("空明文应可加密: %q %v", cipher, err)
	}
	if got := b.Decrypt(cipher); got != "" {
		t.Fatalf("空明文解密应返回空串，实际 %q", got)
	}
}

func TestEncryptRandomIV(t *testing.T) {
	b := New("k", "jwt")
	c1, _ := b.Encrypt("same")
	c2, _ := b.Encrypt("same")
	if c1 == c2 {
		t.Fatal("同一明文两次加密结果应不同（随机 IV）")
	}
	if b.Decrypt(c1) != "same" || b.Decrypt(c2) != "same" {
		t.Fatal("两个密文都应能解密")
	}
}

func TestDecryptTamperedReturnsEmpty(t *testing.T) {
	b := New("k", "jwt")
	cipher, _ := b.Encrypt("secret-value")
	raw, _ := base64.StdEncoding.DecodeString(cipher)
	for _, idx := range []int{0, 12, 20, len(raw) - 1} {
		bad := append([]byte(nil), raw...)
		bad[idx] ^= 0x01
		if got := b.Decrypt(base64.StdEncoding.EncodeToString(bad)); got != "" {
			t.Fatalf("篡改第 %d 字节后应解密失败返回空串，实际 %q", idx, got)
		}
	}
}

func TestDecryptMalformedInputs(t *testing.T) {
	b := New("k", "jwt")
	for _, in := range []string{"", "not-base64!!!", base64.StdEncoding.EncodeToString([]byte("short")), base64.StdEncoding.EncodeToString(make([]byte, 27))} {
		if got := b.Decrypt(in); got != "" {
			t.Fatalf("非法密文 %q 应返回空串，实际 %q", in, got)
		}
	}
}

func TestDifferentKeyCannotDecrypt(t *testing.T) {
	a := New("key-a", "jwt")
	b := New("key-b", "jwt")
	cipher, _ := a.Encrypt("hello")
	if got := b.Decrypt(cipher); got != "" {
		t.Fatalf("换主密钥后不应解开旧密文，实际 %q", got)
	}
}

func TestEncKeyFallsBackToJWTSecret(t *testing.T) {
	onlyJWT := New("", "same-jwt")
	explicit := New("same-jwt", "other")
	cipher, _ := onlyJWT.Encrypt("v")
	if got := explicit.Decrypt(cipher); got != "v" {
		t.Fatalf("encKey 为空时应回落到 jwtSecret: %q", got)
	}
}
