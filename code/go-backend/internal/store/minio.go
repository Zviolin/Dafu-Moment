// MinIO 对象存储客户端（对应 Node 版 db/minio.js）：桶初始化 + 公共读策略。
package store

import (
	"bytes"
	"context"
	"io"
	"log"
	"strconv"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"github.com/dafu-shike/go-backend/internal/config"
)

// MinIO 对象存储
type MinIO struct {
	client *minio.Client
	Bucket string
}

// OpenMinIO 建立客户端（桶初始化失败不阻断启动，上传时重试）
func OpenMinIO(c *config.MinIOConfig) (*MinIO, error) {
	client, err := minio.New(c.Host+":"+strconv.Itoa(c.Port), &minio.Options{
		Creds:  credentials.NewStaticV4(c.User, c.Password, ""),
		Secure: false,
	})
	if err != nil {
		return nil, err
	}
	m := &MinIO{client: client, Bucket: c.Bucket}
	if err := m.EnsureBucket(); err != nil {
		log.Printf("[minio] 初始化失败（稍后重试）: %v", err)
	}
	return m, nil
}

// EnsureBucket 确保桶存在且公共可读
func (m *MinIO) EnsureBucket() error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	exists, err := m.client.BucketExists(ctx, m.Bucket)
	if err != nil {
		return err
	}
	if !exists {
		if err := m.client.MakeBucket(ctx, m.Bucket, minio.MakeBucketOptions{}); err != nil {
			return err
		}
		log.Printf("[minio] 已创建桶 %s", m.Bucket)
	}
	policy := `{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"AWS":["*"]},"Action":["s3:GetObject"],"Resource":["arn:aws:s3:::` + m.Bucket + `/*"]}]}`
	if err := m.client.SetBucketPolicy(ctx, m.Bucket, policy); err != nil {
		return err
	}
	log.Printf("[minio] 桶就绪（公共读）")
	return nil
}

// Put 上传对象
func (m *MinIO) Put(ctx context.Context, key string, data []byte, contentType string) error {
	_, err := m.client.PutObject(ctx, m.Bucket, key, bytes.NewReader(data), int64(len(data)),
		minio.PutObjectOptions{ContentType: contentType})
	return err
}

// Get 下载对象
func (m *MinIO) Get(ctx context.Context, key string) ([]byte, error) {
	obj, err := m.client.GetObject(ctx, m.Bucket, key, minio.GetObjectOptions{})
	if err != nil {
		return nil, err
	}
	defer obj.Close()
	return io.ReadAll(obj)
}

// Remove 删除对象（失败忽略）
func (m *MinIO) Remove(ctx context.Context, key string) {
	_ = m.client.RemoveObject(ctx, m.Bucket, key, minio.RemoveObjectOptions{})
}
