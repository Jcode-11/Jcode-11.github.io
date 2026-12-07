---
title: '从 AES、RSA 到 HTTPS：把加密、签名、证书和 TLS 串起来'
description: '从能打印密钥、密文和解密结果的 Node.js 小例子出发，理解公私钥、签名验签、CA、Let’s Encrypt、PEM，以及浏览器访问 HTTPS 的完整过程。'
slug: 'https-aes-rsa-certificates'
date: 2026-12-07T00:00:00+08:00
image: 'cover.svg'
categories:
  - 网络与安全
tags:
  - HTTPS
  - TLS
  - 密码学
  - Node.js
  - 学习笔记
draft: false
---

刚开始理解 HTTPS 时，我把好几个问题混在了一起：公钥为什么可以验签？证书里有没有私钥？浏览器访问网站时，会不会去找 CA 确认？SHA-256 看起来到处都是，它究竟是在加密还是签名？

这些问题适合一个一个拆开。先看清楚每一步的输入、密钥和输出，再把它们放回浏览器访问网站的过程里。

本文一直使用两个场景：**后端向手机发送门锁密码，以及浏览器访问一个假设的网站 `abc.com`。** 代码只使用 Node.js 内置的 `crypto`，无需安装依赖。下载的三个 `.cjs` 文件已在 Node.js v22.18.0 中实际运行验证；每次运行都会生成新的学习用密钥，打印的密钥和密文也会变化。

## 1. 加密与签名，分别解决什么问题？

假设后端要发送这句话：

~~~text
门锁密码：123456
~~~

**加密**关注谁能读到它。原文变成密文，接收方使用正确的密钥恢复原文。

**签名**关注收到的内容是否与签名匹配，以及签名是否对应某个公钥。发送方用私钥签名，接收方用可信的发送方公钥验签。签名本身不会隐藏原文。

| 操作 | 输入 | 输出 |
| --- | --- | --- |
| 加密 | 原文、加密所需的密钥与参数 | 密文等材料 |
| 解密 | 密文、解密所需的密钥与参数 | 原文，或失败 |
| 签名 | 原文、签名者私钥 | 数字签名 |
| 验签 | 原文、收到的签名、签名者公钥 | 通过或不通过 |

例如，骗子也可以拿着公开的接收方公钥，加密一句假的“订单已支付”。接收方能够解密这条消息，不能仅凭这件事认定消息来自支付平台。

**保密与身份认证，需要分别解决。**

## 2. AES：双方需要知道同一份密钥

AES 是对称加密算法。后端与手机需要持有同一份秘密密钥。

以 AES-256 为例，密钥是 **32 字节的二进制数据**。程序可以这样生成它：

~~~javascript
const key = crypto.randomBytes(32);
~~~

下面是一次实际生成并完成加解密的结果，密钥用十六进制显示：

~~~text
AES 密钥：038513a16ebe8356d77d29a2d835b4d83c2482db41e1d52751106575b65ae522
原文：门锁密码：123456
密文（Base64）：/jBmgZgjZHyX0C3mf5ZDBmOoqAAZ
IV：1552337005ffe7de1b320262
认证标签：66da30e6c20074e690658d94ce2bcbb8
使用上述密钥、IV 和认证标签解密后：门锁密码：123456
~~~

这里显示了 64 个十六进制字符，因为一个字节用两个十六进制字符表示。它仍然是 32 字节密钥。实际加密时传入的是二进制 `Buffer`，不是把这 64 个字符当成 64 字节的密钥。

### IV 和认证标签是什么？

实际使用 AES 时还要选择一种工作模式。这里用的是 **AES-GCM**，它同时提供加密和完整性校验。

`iv` 是初始化向量，在 GCM 中也常叫 nonce。可以先理解为本次加密使用的一个编号。**同一密钥下，GCM 的 IV 必须保持唯一。** 示例每次生成随机的 12 字节 IV；实际高频系统还需要管理密钥使用量或明确设计 nonce 分配方案。

同一份密钥加密相同的原文，使用不同的 IV，可以得到不同的密文。接收方解密时必须使用加密时的那个 IV，不能重新生成一个。

`tag` 是认证标签。接收方通过它检查密文及相关认证输入是否被修改。密钥错误或认证失败时，程序应拒绝结果。

| 材料 | 接收方是否需要 | 是否需要保密 |
| --- | --- | --- |
| AES 密钥 | 需要 | 需要 |
| IV | 需要 | 不需要 |
| 密文 | 需要 | 可以传输 |
| 认证标签 | 需要 | 不需要 |

所以，网络上传输的可以是“密文 + IV + 认证标签”，密钥需要另行安全交付或协商产生。

### 一个从上往下执行的 AES 例子

保存为 `01-aes.cjs`，运行 `node 01-aes.cjs`。也可以[下载完整示例](01-aes.cjs)。示例在一个进程中模拟后端和手机，假设双方已经安全获得同一份密钥。

~~~javascript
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
~~~

`Buffer` 表示二进制字节；Base64 和十六进制只是把字节显示成字符串的编码方式。对密文做 Base64 编码，并没有再加密一次。

GCM 的认证标签也有助于检测篡改，但任何持有这份 AES 密钥的一方都能产生有效的密文与标签；它与后面讲的公私钥数字签名有不同的信任关系。

## 3. RSA：接收方公钥加密，接收方私钥解密

公钥和私钥是算法一起生成、在数学上配对的两份数据。

“非对称密码”包含加密、签名、密钥协商等用途。RSA 支持加密和签名，但不是所有公私钥算法都支持这两种操作，例如 ECDSA 用于签名。

在“后端向手机发送秘密”这个场景中，手机先生成一对 RSA 密钥：

~~~text
手机公钥 → 交给后端
手机私钥 → 留在手机

后端：原文 + 手机公钥 → 密文
手机：密文 + 手机私钥 → 原文
~~~

这次使用的是接收方的密钥。后端加密时不需要知道手机私钥。

### 公私钥长什么样？

下面的 Node.js 例子会把本次新生成的公私钥完整打印出来，大致是这种外观：

~~~text
-----BEGIN PUBLIC KEY-----
中间是多行 Base64 文本……
-----END PUBLIC KEY-----

-----BEGIN PRIVATE KEY-----
中间是多行 Base64 文本……
-----END PRIVATE KEY-----
~~~

这些头尾标记属于 PEM 格式。公钥和私钥不是人随手写的两个密码，程序会生成符合算法要求、互相配套的数据。

下面打印的是学习用临时私钥，方便观察。真实业务中应保密保存私钥，避免把它写入日志或发布到文章中。

保存为 `02-rsa.cjs`，运行 `node 02-rsa.cjs`，或者[下载完整示例](02-rsa.cjs)。

~~~javascript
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
~~~

这里明确使用 **RSA-OAEP + SHA-256**。对于示例的 2048 位 RSA，单次可加密的原文最多是 `256 - 2 × 32 - 2 = 190` 字节，中文通常一个字符就占多个 UTF-8 字节。

### 为什么还要结合 AES？

对称加密适合大量数据，RSA 适合加密 AES 密钥这样的少量材料。应用层混合加密可以这样组合：

~~~text
发送方：
生成 AES 密钥 → 用 AES 加密内容
             → 用接收方 RSA 公钥加密 AES 密钥

发送：内容密文、IV、认证标签、加密后的 AES 密钥

接收方：
用 RSA 私钥解出 AES 密钥 → 用 AES 密钥解密内容
~~~

**RSA 加密的是 AES 密钥。** 不需要把整段内容密文再交给 RSA 加密。

这是一种混合加密方案。后面介绍的 TLS 1.3 使用临时密钥协商建立秘密，不能把这一小例子直接当成现代 HTTPS 握手。

## 4. 签名验签：发送方私钥签名，发送方公钥验签

现在换一个目标：后端向手机发送“订单1001支付了200元”，手机需要检查它是否与后端生成的签名匹配。

这次由后端生成并保管签名密钥：

~~~text
后端私钥 → 后端保管，用来签名
后端公钥 → 手机可信地获得，用来验签

后端：原文 + 自己的私钥 → 签名
手机：收到的原文 + 收到的签名 + 后端公钥 → true / false
~~~

与 RSA 加密场景对照：**加密使用接收方的公钥；签名使用发送方的私钥。**

### 公钥会再签一次，比较两个签名吗？

不会。公钥用来检查收到的签名与原文之间的数学关系，不会生成第二份签名。

~~~javascript
const signature = crypto.sign('sha256', 原文, 私钥);
const valid = crypto.verify('sha256', 原文, 公钥, signature);
~~~

这里是表达输入关系的示意代码。下面才是可以直接运行的完整例子。

公私钥算法的数学设计让“有公钥验证签名”容易，而“仅凭公钥为指定内容构造有效签名”在安全参数下计算上很难。私钥持有者则能够有效地生成签名。

保存为 `03-sign.cjs`，运行 `node 03-sign.cjs`，或者[下载完整示例](03-sign.cjs)。

~~~javascript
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
~~~

你会看到原文验签为 `true`，把金额从 200 改成 2000 后，原来的签名验不过，结果为 `false`。原文一直是可读的，签名本身没有隐藏内容。

这里采用 Node.js 对 RSA 默认的 PKCS#1 v1.5 签名方案，并指定 SHA-256，便于观察最短的 API 调用。TLS 1.3 握手如果使用 RSA 签名，要求采用 RSA-PSS；应用例子的参数与协议要求需要分清。

还有一个前提：**手机必须可信地获得后端公钥。** 如果攻击者把消息、公钥和签名全换成自己的，单次验签本身无法识别“这个公钥究竟是谁的”。

这正是证书要补上的一环。

## 5. SHA-256、SHA-1、MD5：它们负责计算摘要

看到 `SHA256withRSA` 时，可以把它拆开理解：SHA-256 是摘要算法，RSA 是签名算法。

~~~text
原文 → 计算 SHA-256 摘要 → RSA 签名方案结合私钥生成签名
~~~

摘要算法把任意长度的输入映射成固定长度的结果，便于在签名方案中处理任意长度的消息。普通哈希不需要秘密密钥，也没有对应的解密操作。

接收方对收到的原文重新计算摘要，再由签名方案结合公钥检查收到的签名是否匹配。**仅有摘要不能证明来源，因为任何人都能计算它。**

| 摘要算法 | 输出长度 | 十六进制显示长度 | 数字签名中的情况 |
| --- | --- | --- | --- |
| MD5 | 128 位 | 32 个字符 | 碰撞安全性已失效，不应用于数字签名 |
| SHA-1 | 160 位 | 40 个字符 | 碰撞安全性已失效，不适合新签名 |
| SHA-256 | 256 位 | 64 个字符 | 常用的安全摘要算法 |

“碰撞”指两份不同的输入得到相同摘要。它会威胁签名对内容的绑定，因此签名需要安全的摘要算法。SHA-384、SHA-512 等也会用于签名方案，不是所有签名都只使用 SHA-256。

Node.js 的 `crypto.sign('sha256', data, privateKey)` 会在签名流程内部处理摘要，不需要先手工计算一遍 SHA-256 再把结果当原文传进去。

关于 MD5、SHA-1 的签名风险，可以继续阅读 [RFC 6151](https://www.rfc-editor.org/rfc/rfc6151.html)、[RFC 9155](https://www.rfc-editor.org/rfc/rfc9155.html) 与 [NIST 的哈希算法说明](https://csrc.nist.gov/projects/hash-functions)。

## 6. 证书：把域名和网站公钥绑定起来

假设浏览器访问 `https://abc.com`，对面的服务器直接说：

> 我是 abc.com，这是我的公钥 A。

浏览器需要验证这个说法。攻击者也能生成自己的公钥 B，并说自己是 `abc.com`。

**证书是一份带签名的声明，把域名与网站公钥等信息绑定起来。** 它可以简化表示为：

~~~text
域名：abc.com
网站公钥：A
有效期：……
签发机构：……
签名算法：……
签发 CA 对证书信息的签名：……
~~~

证书包含公钥，不包含网站私钥。CA 的签名也不包含 CA 私钥。

### Let’s Encrypt 在什么时候参与？

网站上线准备时，运营者或证书客户端先生成网站密钥，向 Let’s Encrypt 提交包含公钥的证书申请，并通过 DNS 记录、指定 HTTP 文件等挑战证明域名控制权。

验证通过后，Let’s Encrypt 的签发 CA 签署证书。网站私钥仍由网站方保管，正常申请流程不需要把它交给 CA。Let’s Encrypt 的这类域名验证证书认证域名控制权与密钥的绑定，不代表它审核了网站业务是否可靠。

~~~text
CA 签发：证书信息 + CA 私钥 → CA 签名

浏览器检查：证书信息 + CA 签名 + 签发 CA 公钥 → 验签
~~~

如果有人把证书里的公钥 A 换成公钥 B，原来的 CA 签名就无法通过验证。

签发流程可以参考 [Let’s Encrypt 官方说明](https://letsencrypt.org/how-it-works/)，证书字段与签名范围见 [RFC 5280](https://www.rfc-editor.org/rfc/rfc5280.html#section-4.1)。

### 浏览器从哪里拿到可信的 CA 公钥？

浏览器或操作系统预先配置了一批受信任的根 CA 证书，其中包含根 CA 公钥。实际网站证书通常由中间 CA 签发：

~~~text
受信任的根 CA → 签发中间 CA 证书 → 中间 CA 签发网站证书
~~~

浏览器逐级验证，最终找到本机信任的根。这叫证书链。根的信任来自预先配置的信任关系，不能仅凭“给自己签了名”获得。

浏览器通常在本机完成证书链和签名验证。证书链补全、撤销状态查询等有时还涉及网络访问，但这不等于每次访问都把网站交给 CA 重新认证。

### 什么是“骗子服务器”？

比如你输入的仍是 `https://abc.com`，但恶意 Wi-Fi 篡改了当前网络给你的 DNS 答复，把你引向攻击者的服务器：

~~~text
正常：abc.com → 你的服务器
被误导：abc.com → 攻击者的服务器
~~~

**连上某个 IP，不等于已经核验那个服务器有资格代表 abc.com。**

如果攻击者交来自己另一个域名的正规证书，域名不匹配；交来自行伪造的证书，通常无法验证到受信任的根。即使复制了真正的 `abc.com` 证书，它还需要对应私钥来完成本次握手签名证明。

## 7. 从访问网站到显示网页：TLS 把这些动作组织起来

TLS 是保护通信的协议，负责协商算法与密钥、验证身份、加密并检测篡改。HTTPS 就是通过 TLS 保护 HTTP。SSL 是较早的前身，今天大家习惯说的“SSL 证书”，通常是用于 TLS 的网站证书。

下面按一次**使用 TCP、TLS 1.3、证书认证的新连接**梳理流程。HTTP/3 使用 QUIC，连接复用、会话恢复也会改变部分细节。

### 第一步：输入网址，查询 DNS

你输入 `https://abc.com/`，浏览器解析网址，并查询或使用已缓存的 DNS 结果，取得服务器 IP。

### 第二步：建立 TCP 连接

浏览器连接服务器，通常使用 443 端口。TCP 负责建立可靠的字节传输通道；这一步还没有完成网站身份验证。

### 第三步：开始 TLS 握手，交换密钥协商材料

浏览器发送 `ClientHello`，带上支持的版本、算法以及临时密钥协商材料等。服务器用 `ServerHello` 选择参数，并回复自己的密钥协商材料。

双方通常通过 ECDHE 等机制，结合各自保密的临时数据与对方公开的材料，计算出共同秘密，再派生密钥。最终的秘密密钥不用直接在网络上传送。

**这些临时协商材料，与证书中的长期网站公钥用途不同。** TLS 1.3 在 `ServerHello` 之后的握手消息也受加密保护，不过此时浏览器还需要继续认证服务器身份。

### 第四步：服务器提供证书和握手签名

服务器发送网站证书及所需的中间证书，并用网站私钥，对本次握手相关内容生成 `CertificateVerify` 签名。

这里出现两份不同时间、不同签名者生成的签名：

| 签名 | 谁生成 | 签什么 | 谁的公钥验证 |
| --- | --- | --- | --- |
| 网站证书上的 CA 签名 | 签发 CA | 证书中的待签名信息 | 签发 CA 公钥，并验证证书链 |
| 本次握手签名 | 网站服务器 | 本次握手相关内容 | 证书中的网站公钥 |

### 第五步：浏览器验证证书与服务器的私钥持有证明

浏览器检查域名、有效期、证书链及适用的证书策略等，再用证书中的网站公钥检查握手签名。

前一项验证确认域名与网站公钥的认证关系；后一项验证确认当前对端能使用对应的网站私钥。只复制证书、没有网站私钥，无法正常完成这个证明。

### 第六步：确认握手完整，准备发送业务数据

双方验证 `Finished` 消息，确认握手内容与协商出的密钥相关关系没有被破坏，完成安全连接建立。收发方向使用分别派生的流量密钥；握手密钥和应用数据密钥也有区分。

上面的顺序用于解释主要消息与检查动作。实际 TLS 实现中，密钥派生和验证会与收发消息交错进行，而非等到检查完证书才首次生成加密密钥。

### 第七步：加密发送 HTTP 请求

浏览器要表达的可能是 `GET /`。TLS 把这些 HTTP 数据通过 AES-GCM 或 ChaCha20-Poly1305 等方案加密并保护完整性，发送给服务器。

服务器的 TLS 实现验证、解密，然后把得到的 HTTP 请求交给 Web 服务或业务程序。

### 第八步：返回网页，浏览器显示

服务器处理请求，把 HTML 等响应经 TLS 加密后发回来。浏览器验证、解密、解析 HTML，并继续请求 CSS、JavaScript、图片等资源，最终显示页面。

连接可以继续供后续请求使用，用完后再关闭。整个过程中，网站私钥不会发给浏览器，应用内容也不会每条都交给 RSA 加解密。

~~~text
浏览器                                  网站服务器
   | ---- DNS 得到地址，建立 TCP 连接 -------- |
   | ---- ClientHello、临时协商材料 --------> |
   | <--- ServerHello、临时协商材料 --------- |
   | <--- 证书、网站握手签名、Finished ------ |
   |      检查证书、验签、确认握手             |
   | ---- Finished -----------------------> |
   | ---- 加密的 HTTP 请求 ----------------> |
   | <--- 加密的 HTTP 响应 ----------------- |
   |      解密、解析、显示网页                 |
~~~

握手消息顺序与密钥用途可对照 [TLS 1.3 标准第 2 节](https://www.rfc-editor.org/rfc/rfc8446.html#section-2) 和[握手签名定义](https://www.rfc-editor.org/rfc/rfc8446.html#section-4.4.3)。

## 8. PEM 是格式，SHA 指纹是摘要

`.pem` 是常见的文本封装方式，内部通常是二进制结构的 Base64 编码，加上头尾标记。它不是一种加密算法，也不能只凭扩展名判断内容。

| PEM 标记 | 常见内容 |
| --- | --- |
| `BEGIN CERTIFICATE` | 证书，包含公钥等信息，不包含私钥 |
| `BEGIN PUBLIC KEY` | 公钥 |
| `BEGIN PRIVATE KEY` | 未加密的私钥 |
| `BEGIN ENCRYPTED PRIVATE KEY` | 加密保存的私钥 |
| `BEGIN CERTIFICATE REQUEST` | CSR 证书申请 |

一个 PEM 文件还可以连续装入多个块，例如多个证书。有的应用也允许把证书与私钥块放进同一文件，所以**“证书不含私钥”与“某个 PEM 文件可能装有私钥”要分清。** Base64 本身没有保密能力。

格式可参考 [RFC 7468](https://datatracker.ietf.org/doc/html/rfc7468)。

### 证书签名算法与证书指纹，有什么区别？

查看证书时可能同时看到：

~~~text
Signature Algorithm: sha256WithRSAEncryption
SHA256 Fingerprint: ……
~~~

前者表示 CA 使用结合 SHA-256 的 RSA 签名方案签署了证书。后者通常是查看工具对整张证书的 DER 二进制编码计算出的 SHA-256 摘要，用来核对证书。

同一张证书可以显示 MD5、SHA-1、SHA-256 等不同指纹，表示工具用不同算法计算摘要，不代表证书被签了三次。指纹任何人都能计算，不能单独提供 CA 的认证。

安装 OpenSSL 后，可以这样查看：

~~~bash
openssl x509 -in cert.pem -noout -text
openssl x509 -in cert.pem -noout -fingerprint -sha256
~~~

直接对 `.pem` 文本文件算 SHA-256，通常与证书指纹不同，因为输入字节不同：一个是带头尾标记、换行等的文本，一个是解析后的 DER 证书。[OpenSSL 对指纹的定义](https://docs.openssl.org/master/man1/openssl-x509/#certificate-printing-options)

## 9. 回看时，用这几个问题检查自己的理解

| 问题 | 回答 |
| --- | --- |
| AES 的加密方与解密方要知道同一份密钥吗？ | 要，密钥需要安全交付或协商产生。 |
| IV 需要保密吗？ | 不需要，但 GCM 中同一密钥下不能重复。 |
| RSA 加密使用谁的公钥？ | 接收方的公钥，接收方用自己的私钥解密。 |
| 签名使用谁的私钥？ | 签名者的私钥，接收方用签名者公钥验签。 |
| 验签会再生成一个签名来比较吗？ | 不会，它检查原文、收到的签名与公钥是否满足验证关系。 |
| 网站证书包含网站私钥吗？ | 不包含。证书里的 CA 签名也不包含 CA 私钥。 |
| 复制证书就能冒充网站吗？ | 还需要对应私钥完成本次握手的签名证明。 |
| 浏览器每次访问都需要找 CA 重新确认吗？ | 通常不需要，本机验证信任链；其他证书检查可能涉及网络请求。 |
| SHA-256 自己能完成公私钥签名吗？ | 不能，它是摘要算法，可以成为签名方案的一部分。 |
| PEM 是一种加密算法吗？ | 不是，它是文本封装格式。 |

再看一次这些材料各自的位置：**网站私钥保存在服务器，网站公钥随证书提供，CA 签名认证证书信息，网站签名证明本次连接的私钥持有能力，TLS 会话密钥保护实际传输内容。**

## 参考与可运行代码

- [AES 示例：01-aes.cjs](01-aes.cjs)
- [RSA 加解密示例：02-rsa.cjs](02-rsa.cjs)
- [签名验签示例：03-sign.cjs](03-sign.cjs)
- [Node.js crypto 官方文档](https://nodejs.org/docs/latest-v22.x/api/crypto.html)
- [Let’s Encrypt：How It Works](https://letsencrypt.org/how-it-works/)
- [Let’s Encrypt：Certificate Compatibility](https://letsencrypt.org/docs/certificate-compatibility/)
- [RFC 5280：X.509 证书与验证](https://www.rfc-editor.org/rfc/rfc5280.html)
- [RFC 8446：TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446.html)
- [RFC 7468：PEM 文本编码](https://datatracker.ietf.org/doc/html/rfc7468)
- [MDN：How the web works](https://developer.mozilla.org/en-US/docs/Learn_web_development/Getting_started/Web_standards/How_the_web_works)
