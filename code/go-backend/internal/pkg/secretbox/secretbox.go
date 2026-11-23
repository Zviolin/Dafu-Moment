// Package secretbox 密钥保险箱（对应 Node 版 utils/secret-box.js）：
// 用户 API 密钥 AES-256-GCM 加密后落库，密文布局 base64(iv12 + tag16 + ciphertext)。
package secretbox

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
)

// Box 加解密器
type Box struct {
	key []byte
}

// New 主密钥 = sha256(AI_ENC_KEY || jwtSecret)
func New(encKey, jwtSecret string) *Box {
	if encKey == "" {
		encKey = jwtSecret
	}
	sum := sha256.Sum256([]byte(encKey))
	return &Box{key: sum[:]}
}

// Encrypt 明文 → base64 密文
func (b *Box) Encrypt(plain string) (string, error) {
	block, err := aes.NewCipher(b.key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	iv := make([]byte, 12)
	if _, err := rand.Read(iv); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nil, iv, []byte(plain), nil)
	// gcm.Seal 输出 ciphertext||tag（tag 在尾部 16 字节），Node 布局为 iv + tag + ciphertext
	ctLen := len(sealed) - gcm.Overhead()
	out := make([]byte, 0, 12+len(sealed))
	out = append(out, iv...)
	out = append(out, sealed[ctLen:]...)
	out = append(out, sealed[:ctLen]...)
	return base64.StdEncoding.EncodeToString(out), nil
}

// Decrypt base64 密文 → 明文；损坏/被篡改时返回空串（上层按未配置降级）
func (b *Box) Decrypt(payload string) string {
	buf, err := base64.StdEncoding.DecodeString(payload)
	if err != nil || len(buf) < 12+16 {
		return ""
	}
	iv := buf[:12]
	tag := buf[12:28]
	data := buf[28:]
	block, err := aes.NewCipher(b.key)
	if err != nil {
		return ""
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return ""
	}
	sealed := make([]byte, 0, len(data)+len(tag))
	sealed = append(sealed, data...)
	sealed = append(sealed, tag...)
	plain, err := gcm.Open(nil, iv, sealed, nil)
	if err != nil {
		return ""
	}
	return string(plain)
}
