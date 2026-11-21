// Package imagehash 图片 magic number 校验与 dHash 感知哈希（对应 Node 版 utils/dhash.js）。
package imagehash

import (
	"bytes"
	"encoding/hex"
	"image"
	"image/color"
	_ "image/jpeg"
	_ "image/png"

	_ "golang.org/x/image/webp"
)

// Sniff 校验 magic number（防改后缀），返回 jpeg/png/webp；不合法返回空串
func Sniff(buf []byte) string {
	if len(buf) < 12 {
		return ""
	}
	if buf[0] == 0xff && buf[1] == 0xd8 && buf[2] == 0xff {
		return "jpeg"
	}
	if buf[0] == 0x89 && buf[1] == 0x50 && buf[2] == 0x4e && buf[3] == 0x47 {
		return "png"
	}
	if string(buf[0:4]) == "RIFF" && string(buf[8:12]) == "WEBP" {
		return "webp"
	}
	return ""
}

// DHash 计算 dHash（64bit）：解码 → 缩放 9×8 灰度 → 横向梯度
func DHash(buf []byte) ([]byte, string, error) {
	img, _, err := image.Decode(bytes.NewReader(buf))
	if err != nil {
		return nil, "", err
	}
	gray := resizeGray(img, 9, 8)
	bin := make([]byte, 8)
	for y := 0; y < 8; y++ {
		for x := 0; x < 8; x++ {
			left := gray[y*9+x]
			right := gray[y*9+x+1]
			if left > right {
				i := y*8 + x
				bin[i>>3] |= 1 << (i & 7)
			}
		}
	}
	return bin, hex.EncodeToString(bin), nil
}

// Hamming 汉明距离
func Hamming(a, b []byte) int {
	dist := 0
	for i := 0; i < len(a) && i < len(b); i++ {
		x := a[i] ^ b[i]
		for x != 0 {
			dist += int(x & 1)
			x >>= 1
		}
	}
	return dist
}

// resizeGray 双线性缩放到 w×h 并转灰度（Jimp greyscale 亮度公式）
func resizeGray(src image.Image, w, h int) []float64 {
	b := src.Bounds()
	sw, sh := b.Dx(), b.Dy()
	out := make([]float64, w*h)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			// 中心对齐映射：(x+0.5)*sw/w - 0.5，边界 clamp
			fx := (float64(x)+0.5)*float64(sw)/float64(w) - 0.5
			fy := (float64(y)+0.5)*float64(sh)/float64(h) - 0.5
			out[y*w+x] = bilinearGray(src, b, fx, fy, sw, sh)
		}
	}
	return out
}

func bilinearGray(src image.Image, b image.Rectangle, fx, fy float64, sw, sh int) float64 {
	x0 := int(fx)
	y0 := int(fy)
	if fx < 0 {
		x0 = 0
	}
	if fy < 0 {
		y0 = 0
	}
	x1 := x0 + 1
	y1 := y0 + 1
	if x0 >= sw {
		x0 = sw - 1
	}
	if y0 >= sh {
		y0 = sh - 1
	}
	if x1 >= sw {
		x1 = sw - 1
	}
	if y1 >= sh {
		y1 = sh - 1
	}
	dx := fx - float64(x0)
	dy := fy - float64(y0)
	if fx < 0 {
		dx = 0
	}
	if fy < 0 {
		dy = 0
	}
	g00 := pixelGray(src, b, x0, y0)
	g10 := pixelGray(src, b, x1, y0)
	g01 := pixelGray(src, b, x0, y1)
	g11 := pixelGray(src, b, x1, y1)
	top := g00*(1-dx) + g10*dx
	bottom := g01*(1-dx) + g11*dx
	return top*(1-dy) + bottom*dy
}

func pixelGray(src image.Image, b image.Rectangle, x, y int) float64 {
	c := color.RGBAModel.Convert(src.At(b.Min.X+x, b.Min.Y+y)).(color.RGBA)
	return 0.2126*float64(c.R) + 0.7152*float64(c.G) + 0.0722*float64(c.B)
}
