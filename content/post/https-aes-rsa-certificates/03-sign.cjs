// 运行：node 03-sign.cjs。打印的密钥是本次新生成的学习用临时密钥。
const crypto = require('node:crypto');

// 1. 这次由发送通知的后端生成密钥：私钥签名，公钥交给手机验签。
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
console.log('后端的公钥，手机需要可信地获得它：\n', publicKey);
console.log('后端的私钥，由后端保管：\n', privateKey);

// 2. 后端用自己的私钥签名。原文保持可读，签名单独生成。
// 此处使用 Node 默认的 RSA PKCS#1 v1.5 签名方案，摘要算法指定 SHA-256。
const content = '订单1001支付了200元';
const signature = crypto.sign('sha256', Buffer.from(content), privateKey);
console.log('原文（没有被加密）：', content);
console.log('后端生成的签名（Base64）：', signature.toString('base64'));

// 3. 手机收到“原文 + 签名”，用后端公钥检查是否匹配。
const valid = crypto.verify('sha256', Buffer.from(content), publicKey, signature);
console.log('手机验签结果：', valid); // true

// 4. 有人篡改金额，但还拿着原来的签名，再验一次。
const changedContent = '订单1001支付了2000元';
const changedValid = crypto.verify(
  'sha256', Buffer.from(changedContent), publicKey, signature,
);
console.log('篡改后的原文：', changedContent);
console.log('篡改后验签结果：', changedValid); // false
