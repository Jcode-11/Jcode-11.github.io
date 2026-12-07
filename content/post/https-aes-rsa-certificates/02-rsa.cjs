// 运行：node 02-rsa.cjs。打印的密钥是本次新生成的学习用临时密钥。
const crypto = require('node:crypto');

// 1. 手机一次生成一对配套的 RSA 公钥和私钥。
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
console.log('手机生成的公钥，可以交给后端：\n', publicKey);
console.log('手机生成的私钥，由手机保管：\n', privateKey);

// 2. 后端拿手机的公钥加密一条短消息，不需要知道手机私钥。
const content = '门锁密码：123456';
const encrypted = crypto.publicEncrypt({
  key: publicKey,
  padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
  oaepHash: 'sha256',
}, Buffer.from(content, 'utf8'));
console.log('后端加密前：', content);
console.log('后端用手机公钥加密后（Base64）：', encrypted.toString('base64'));

// 3. 手机收到密文，用自己的私钥解密，参数与加密端一致。
const decrypted = crypto.privateDecrypt({
  key: privateKey,
  padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
  oaepHash: 'sha256',
}, encrypted);
console.log('手机用私钥解密出来：', decrypted.toString('utf8'));

// 这套参数单次最多加密 190 字节；大量内容可用 AES，加密 AES 密钥再用 RSA。
