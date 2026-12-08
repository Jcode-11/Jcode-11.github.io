---
title: '从浏览器插件到桌面自动化：Native Messaging 与 UI Automation 的运行逻辑'
description: '从批量填表和选择本地文档出发，理解浏览器插件、本机辅助程序、Windows 控件树，以及 Native Messaging 能做什么、何时需要、如何运行。'
slug: 'browser-extension-native-messaging-desktop-automation'
date: 2026-12-08T00:00:00+08:00
image: 'cover.svg'
categories:
  - 自动化与工具
tags:
  - 浏览器插件
  - Native Messaging
  - UI Automation
  - PowerShell
  - 学习笔记
draft: false
---

我最初只想把一份 JSON 里的接口资料，自动填写到网页表单中。插件填完接口名称、地址和参数后，还有一步很麻烦：上传对应的 Word 文档。

网页里的“本地上传”按钮可以点击，但弹出来的“打开”窗口属于 Windows。网页脚本与系统窗口面对的是两套不同的界面。

这让我接着产生几个问题：辅助程序到底是什么？它为什么能找到输入框？既然文件窗口能操作，其他桌面软件是不是也可以？这些能力是不是浏览器插件独有的？

本文用这个场景，把三个层次串起来：**插件处理网页，Native Messaging 传递任务，本机程序调用系统能力。** 文中的域名、程序名和路径均为学习示例。

## 1. 这套技术大概能做什么？

设想一个日常工作流程：读取接口 JSON，填写网页中的字段，再为每条接口选择对应文档，核对后保存。

| 操作 | 可以使用的能力 | 需要核对的结果 |
| --- | --- | --- |
| 读取用户选择的 JSON | 插件页面的文件读取能力 | JSON 是否有效、是否选中了正确接口 |
| 填写网页输入框、下拉框、参数表 | 网页 DOM 与页面事件 | 页面是否接受并保存了填写值 |
| 点击网页的“本地上传” | 网页按钮与事件 | 文件选择窗口是否真的打开 |
| 在系统文件窗口填写路径、点击打开 | Windows UI Automation | 是否选中了预期文件 |
| 判断平台上传是否完成 | 网页状态或平台返回结果 | 文件名、成功提示与错误信息 |
| 最终保存接口 | 页面操作与用户确认 | 是否保存成功，是否存在重复记录 |

自动化也可以扩展到第三方桌面软件：输入业务数据、选择菜单、切换选项卡、读取可访问的列表、执行导入导出等。软件不必由自己开发，但它必须提供可以使用的接口或界面能力，当前账号也必须有相应权限。

例如，业务系统有正式 API 时，可以直接提交数据；软件提供脚本或对象模型时，可以调用它；只能通过界面完成的步骤，才需要寻找按钮、输入框和窗口。

## 2. 浏览器插件负责什么？

浏览器中的表单，在程序看来是一组 DOM 节点：输入框、按钮、下拉框、表格、iframe 等。

插件可以在获得页面访问权限后注入内容脚本。脚本查找目标节点、填写值并触发相应事件。内容脚本共享页面的 DOM，但默认拥有独立的 JavaScript 执行环境，并不等于直接拿到了网页所有脚本变量。[Chrome 内容脚本说明](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)

对于由用户点击发起的任务，`activeTab` 配合 `scripting` 可以临时获得当前标签页的相关访问能力；这也不代表可以访问任意页面或任意跨域 iframe。[activeTab 权限说明](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)

业务页面还可能使用 React、Vue 等框架。因此，“输入框看起来有值”不一定意味着表单内部状态已经更新；填写后应检查页面实际接受的状态，而不是只修改一个 HTML 属性就算完成。

不过，网页里的按钮和系统文件窗口之间有一道边界：**“本地上传”是网页元素，弹出的文件选择窗口是操作系统界面。** 用 `document.querySelector()` 查不到 Windows 对话框里的文件名输入框。

普通网页脚本也不能把任意本地路径直接赋给文件输入框并静默读取文件。文件访问需要浏览器允许的机制和用户授权；给插件增加普通网页操作能力，并不会自动赋予它任意文件访问权限。

## 3. 辅助程序是什么，必须是 EXE 吗？

辅助程序是一个在本机运行、接收任务并返回结果的程序。它可以由 C#、C++、Python、Node.js 等语言编写，也可以由脚本和启动器组合起来。

这次使用的是脚本形式，大致分工如下：

| 文件 | 作用 |
| --- | --- |
| `native-host.json` | 描述程序名称、启动位置和允许调用它的插件 |
| `host.cmd` | 选择运行环境并启动辅助脚本 |
| `host.ps1` | 接收消息、分派任务、返回结果 |
| `probe.ps1` | 检测文件窗口及控件 |
| `select-document.ps1` | 定位输入框、填写路径并执行打开动作 |
| `register.ps1` | 把清单文件位置登记到 Chrome 查找的位置 |

`.ps1` 是 PowerShell 脚本，本质上是文本，需要 `powershell.exe` 或 `pwsh.exe` 执行。负责窗口自动化的脚本仍然要调用 Windows 提供的 API，PowerShell 本身并不是一套独立的桌面识别系统。

也可以把辅助逻辑做成 `desktop-helper.exe`。对插件而言，核心约定仍然是“发送什么任务、收到什么结果”，只是程序的部署与启动方式发生变化。

## 4. Native Messaging 如何连接两边？

Native Messaging 是 Chrome 扩展与本机程序交换消息的机制。它负责通信，窗口识别和操作由本机程序实现。

这套通信机制可用于 Windows、macOS 和 Linux，但本机程序的安装、注册和系统能力需要分别适配。本文使用的 Windows UI Automation 只解决 Windows 桌面界面问题。

![浏览器插件、本机程序与桌面控件之间的关系](architecture.svg)

以 Windows 上的一个示例程序 `com.example.desktop_bridge` 为例，Chrome 可以通过以下注册表位置查找其清单文件：

~~~text
HKEY_CURRENT_USER\Software\Google\Chrome\NativeMessagingHosts\com.example.desktop_bridge
~~~

注册项的默认值指向清单文件，清单再指向本机程序，并用 `allowed_origins` 限定允许调用的插件 ID。这是一条发现和启动程序的路径，不等于把它安装成了常驻的 Windows 服务。[Native Messaging 注册与清单说明](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)

实际通信可以按下面的顺序理解：

1. 插件发送一个任务，例如 `selectDocument`，附带所选接口的文档路径。
2. Chrome 找到注册信息和清单，启动本机进程。
3. 插件与本机程序通过标准输入、标准输出交换消息。
4. 本机程序完成操作，或返回可理解的错误。

消息主体是 UTF-8 编码的 JSON，前面附有一个 32 位的消息长度。因而本机程序不能随意向标准输出打印日志，否则会破坏通信格式；日志应单独处理，例如写到标准错误或日志文件。

`sendNativeMessage()` 适合一次请求、一次结果；`connectNative()` 建立可持续交换消息的连接。前者每次请求会启动一个新的宿主进程，后者的进程生命周期与连接相关。[Native Messaging 协议和进程生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging#native-messaging-protocol)

这里传递的文档路径只是数据。本机程序仍需核对任务类型、参数、目标窗口和文件范围，不能把网页传来的字符串直接当成系统命令执行。

## 5. 浏览器里哪些地方可以调用 Native Messaging？

要分清“浏览器里的哪段代码”，以及“哪些业务场景”。先看代码运行的位置：

| 运行位置 | 能否直接调用 Native Messaging | 通常怎样连接 |
| --- | --- | --- |
| Manifest V3 扩展后台 Service Worker | 可以，需声明 `nativeMessaging` 权限 | 统一分派本机任务 |
| 扩展自己的页面，如 popup、设置页 | 可以，需相应权限 | 用户点击按钮后发起任务 |
| 注入网页的 content script | 不能直接调用 | 先发消息给扩展后台，再由后台调用 |
| 普通网页及其 iframe | 不能直接调用 | 如需协作，必须通过经过授权和校验的扩展桥接 |
| 浏览器 DevTools 控制台中的普通页面脚本 | 不会因为打开控制台就获得该权限 | 应按实际扩展运行上下文判断 |

这些入口限制见 [Chrome Native Messaging 调用说明](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging#connecting-to-a-native-application)。

一个网页确实可以在扩展明确配置并验证来源的情况下，把请求交给扩展，再由扩展决定是否转交本机程序；这仍然是间接调用，并非网页获得了任意运行本机程序的能力。[网页与扩展消息通信](https://developer.chrome.com/docs/extensions/develop/concepts/messaging#messages-from-web-pages)

对于我们的填表插件，由后台承担本机任务还有一个实际好处：打开系统文件窗口时，插件 popup 可能关闭。较长的任务和结果不应只依赖 popup 里的临时变量。

## 6. 哪些业务场景值得用 Native Messaging？

判断标准是：**网页任务是否确实需要安装在本机的软件、系统接口或设备能力。**

| 场景 | 浏览器侧负责 | 本机程序负责 |
| --- | --- | --- |
| 网页填报与桌面文件选择联动 | 读取业务数据、定位表单和上传入口 | 在支持的文件窗口中选择指定文档 |
| 调用本地文档工具 | 发出生成、转换或处理请求 | 调用本地工具，返回处理状态或产物信息 |
| 网页与企业客户端协作 | 提供订单、客户或任务上下文 | 调用客户端正式接口，或操作支持的桌面控件 |
| 扫描仪、读卡器、标签打印机等设备集成 | 提供操作入口，展示结果 | 调用已安装的驱动或厂商 SDK |
| 本地诊断、日志分析、文件处理 | 选择任务和参数，展示报告 | 在授权范围内读取、分析或处理本地资源 |

这些是可设计的用途，不代表安装一个插件后就全部可用。每种用途都需要实现对应本机程序，并验证环境、驱动、权限和实际业务结果。

如果只是在网页中填几个字段、整理网页数据、下载浏览器已提供的文件，通常先使用扩展和浏览器现有 API。只有确实涉及本机能力时，才增加这个通信环节。

文件上传也不只有操作系统窗口这一种办法：测试工具可以提供文件上传接口，平台也可能提供正式上传 API。应根据当前平台允许的接入方式选择，不能把操作文件窗口当成所有上传自动化的必经步骤。

## 7. UI Automation 怎样找到桌面窗口和控件？

Windows UI Automation 是一套界面可访问性框架，也可用于自动化测试。它让程序读取界面元素的属性，并在元素支持的范围内执行操作。[Microsoft UI Automation 概述](https://learn.microsoft.com/en-us/windows/win32/winauto/entry-uiauto-win32)

可以把它看成两方协作：目标软件或系统代理提供控件信息，自动化程序读取这些信息。Windows 的标准控件通常已有相应支持；自定义控件是否完整可用，取决于其实现。[UI Automation Provider 说明](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-providersoverview)

用户看到的是界面，自动化客户端读到的则类似一棵树：

~~~text
桌面
└── Chrome 窗口
    └── “打开”对话框
        ├── 文件名组合框
        │   └── 文件名编辑框
        ├── 文件类型下拉框
        ├── “打开”按钮
        └── “取消”按钮
~~~

元素具有名称、控件类型、AutomationId、所属进程等属性。我们的检测会先确定目标 Chrome 文件窗口，再在窗口内部寻找文件名编辑框和打开按钮。

这次观察到的文件名控件编号是 `1148`，打开按钮编号是 `1`，但它们只是当前对话框的线索。**编号不能单独充当身份，也不是所有软件通用的编号。** 文件列表中别的元素可能恰好也叫 `1`，因此要同时限定窗口、控件类型和实际能力。

另一个实际问题是查找范围：文件窗口可能挂在浏览器下面。只查桌面的直接子元素会漏掉它；应沿正确的层级继续查找，避免对整棵桌面树不加限制地反复扫描。

## 8. 找到控件后，为什么能填写和点击？

控件不仅有名称和类型，还可以暴露“支持哪些操作”。UI Automation 把这些能力叫做 Control Pattern。

| Pattern | 表示的能力 | 常见用途 |
| --- | --- | --- |
| `ValuePattern` | 读取或设置值 | 填写文件名、业务输入框 |
| `InvokePattern` | 执行动作 | 点击打开、确定等按钮 |
| `SelectionPattern` | 读取或改变选择 | 列表选择 |
| `ExpandCollapsePattern` | 展开和折叠 | 菜单、组合框 |
| `ScrollPattern` | 滚动内容 | 列表和可滚动区域 |

控件类型和 Pattern 不是一一对应关系，某个控件也可能同时支持多种 Pattern。[Microsoft 控件模式说明](https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/ui-automation-control-patterns-overview)

下面两行只展示已经定位并确认能力后的核心动作，并不是可以独立运行的完整上传脚本：

~~~powershell
$valuePattern.SetValue($documentPath)
$invokePattern.Invoke()
~~~

程序把路径交给控件提供的设置接口，再请求按钮执行动作。它不一定需要模拟鼠标移动，也不需要先截图找坐标。

但“找到一个元素”不等于“这个元素可以填写”。如果读到的只是普通容器，或者对应 Pattern 不可用，就应停止、报告具体原因，继续确认运行环境和控件暴露情况。

## 9. 从点击插件到上传，完整执行逻辑是什么？

把各部分接起来，一次操作可以分为六个阶段：

1. **确定任务**：用户选中接口，插件读取其标识、地址和文档路径。
2. **检查网页**：确认当前表单属于这个接口，定位唯一的上传入口。
3. **准备本机任务并打开窗口**：让辅助程序等待目标文件窗口，再触发网页上传按钮，避免窗口打开后任务丢失。
4. **等待控件就绪**：文件窗口出现不代表内部控件已经准备好，需要有限时的等待，并排除失效的窗口记录。
5. **选择文档**：重新核对目标窗口、输入框和按钮，写入路径，读取确认，再执行打开。
6. **检查业务结果**：浏览器确认所选文件和上传状态，用户核对后决定保存。

每个阶段都应该有独立结果：程序启动成功、找到窗口、找到可操作控件、写入路径、点击打开、平台上传成功、表单保存成功，是不同的事情。

因此，辅助程序返回“已点击打开”，并不能证明服务器已经接收文档；平台显示文档上传成功，也不能证明整张表单已保存。

## 10. 能操作第三方软件，是不是就能自由控制整个桌面？

能操作很多软件，但范围由接口支持、运行环境和权限共同决定。可以按下面的顺序评估：

| 优先考虑的方式 | 适合什么情况 | 主要依赖 |
| --- | --- | --- |
| 软件正式 API、SDK、脚本或对象模型 | 软件已有集成能力 | 接口文档、账号权限、兼容版本 |
| 浏览器 DOM 或浏览器自动化工具 | 目标步骤在网页中 | 页面结构、浏览器权限、会话状态 |
| UI Automation | 桌面控件可识别、可操作 | 可访问性支持、控件状态和进程权限 |
| 截图识别与鼠标键盘 | 缺少可用结构信息、只能看到画面 | 分辨率、缩放、窗口位置、图像识别效果 |

独立桌面程序、RPA、PowerShell 或其他语言同样可以调用桌面自动化能力；Playwright、Selenium 等工具可以处理浏览器任务。**插件的价值是把能力接到用户已经打开的网页和业务流程里，自动化能力本身并非插件独有。**

Native Messaging 也不会自动提权、消除沙箱隔离或开放其他用户的桌面。辅助程序能否看到某个窗口，仍要在目标环境中验证。

## 11. 这次排查中，哪些经验值得保留？

- **编码也是程序行为的一部分。** 含中文的 PowerShell 脚本应明确编码，尤其要考虑 Windows PowerShell 5 对无 BOM UTF-8 文件的读取差异。
- **窗口层级要实测。** 对话框可能位于浏览器内部，而不是桌面的直接子层。
- **控件编号只是线索。** 检测到 `1148`，不能直接宣布“找到可填写的文件名输入框”；还要核对类型和 Pattern。
- **界面存在加载过程。** 刚找到窗口时，内部控件可能尚未就绪，应等待并设置超时，而不是第一次查不到就永久失败。
- **运行环境需要对照验证。** 在这次机器和窗口的对照检测中，Windows PowerShell 5 与 PowerShell 7 读取到的可操作控件不同。这是当前环境的观察，尚不能据此断言具体内部原因，更不能推导为所有 PowerShell 5 都不支持 UI Automation。
- **区分配置与运行结果。** 注册项存在不证明程序能启动，通信成功不证明控件可用，控件可用也不证明上传和保存成功。

本文对应实践已验证消息通信、文件窗口检测，以及在所测 PowerShell 7 环境中读取到文件名输入框和打开按钮。本文不把尚未完成端到端验证的整条上传、保存流程描述为已经成功。

后续实现还应限定允许的任务和来源、校验输入路径、避免选中其他软件窗口，并把超时、重复操作和业务失败结果返回到用户界面。这样才能把“能点击一次”的演示，变成可以反复使用的工作工具。

## 参考资料

- [Chrome：Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
- [Chrome：Content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- [Chrome：activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)
- [Chrome：Message passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging)
- [Microsoft：UI Automation](https://learn.microsoft.com/en-us/windows/win32/winauto/entry-uiauto-win32)
- [Microsoft：UI Automation Providers Overview](https://learn.microsoft.com/en-us/windows/win32/winauto/uiauto-providersoverview)
- [Microsoft：UI Automation Control Patterns Overview](https://learn.microsoft.com/en-us/dotnet/framework/ui-automation/ui-automation-control-patterns-overview)
