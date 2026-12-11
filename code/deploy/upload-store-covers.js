/* 一次性：把内置 store/ 门店实拍图上传到 MinIO（幂等，已存在的同大小对象跳过） */
const fs = require('fs');
const path = require('path');
const Minio = require('minio');

const DIR = '/covers';
const BUCKET = 'dafu-images';
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

const cli = new Minio.Client({
    endPoint: 'minio',
    port: 9000,
    useSSL: false,
    accessKey: process.env.MINIO_USER || 'dafu-minio',
    secretKey: process.env.MINIO_PASSWORD || 'dafu-minio-2026',
});

function walk(dir, base, out) {
    for (const name of fs.readdirSync(dir)) {
        const abs = path.join(dir, name);
        const st = fs.statSync(abs);
        if (st.isDirectory()) walk(abs, base, out);
        else out.push({ abs, key: path.relative(base, abs).split(path.sep).join('/'), size: st.size });
    }
    return out;
}

(async () => {
    const files = walk(DIR, DIR, []).filter((f) => f.key.startsWith('store/'));
    let up = 0, skip = 0, fail = 0;
    for (const f of files) {
        const ext = f.key.slice(f.key.lastIndexOf('.') + 1).toLowerCase();
        try {
            const st = await cli.statObject(BUCKET, f.key).catch(() => null);
            if (st && Number(st.size) === f.size) { skip++; continue; }
            await cli.putObject(BUCKET, f.key, fs.createReadStream(f.abs), f.size, {
                'Content-Type': MIME[ext] || 'application/octet-stream',
            });
            up++;
        } catch (e) {
            fail++;
            console.log('FAIL', f.key, e.message);
        }
    }
    console.log(`store 对象：共 ${files.length}，上传 ${up}，已存在 ${skip}，失败 ${fail}`);
})();