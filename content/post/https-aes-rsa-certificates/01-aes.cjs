// 运行：node 01-aes.cjs。无需安装依赖。
const crypto = require('node:crypto');

// 1. 后端生成一份 AES-256 密钥：32 字节。
const key = crypto.randomBytes(32);
const content = '门锁密码：123456';
console.log('后端生成的密钥（十六进制）：', key.toString('hex'));
console.log('加密前：', content);

// 2. 后端用这份密钥加密。每次加密生成新的 IV，同一密钥下不能重复。
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const encrypted = Buffer.concat([
  cipher.update(content, 'utf8'),
  cipher.final(),
]);
const tag = cipher.getAuthTag();
console.log('加密后（Base64）：', encrypted.toString('base64'));
console.log('IV（十六进制）：', iv.toString('hex'));
console.log('认证标签（十六进制）：', tag.toString('hex'));

// 3. 模拟手机已安全获得同一份 key，并收到了密文、IV、认证标签。
// Base64、十六进制只是二进制的显示方式，不是加密算法。
console.log('手机解密时使用的密钥：', key.toString('hex'));
const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
  authTagLength: 16,
});
decipher.setAuthTag(tag);
const decrypted = Buffer.concat([
  decipher.update(encrypted),
  decipher.final(), // 验证认证标签；失败时抛错，不返回明文。
]);
console.log('手机解密出来：', decrypted.toString('utf8'));
