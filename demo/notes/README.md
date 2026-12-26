# Vditor Notes · 自托管私人 Markdown 笔记站

基于 [Vditor](https://github.com/Vanessa219/vditor) 的单用户 Markdown 笔记站示例：纯静态前端 + PHP 8.2 单入口后端，无需数据库，数据以 JSON 文件保存在站点根目录之外。

## 功能

- **项目 / 文档两级管理**：项目可包含多篇文档，支持在线新建、重命名、删除，`.md` 本地上传与下载。
- **自动保存**：编辑停止后自动保存到服务器，右上角显示保存状态。
- **图片上传**：编辑器内上传图片，图片资源仅登录后可访问。
- **访问控制**：访问口令（`password_hash`）、保持登录（30 天轮换令牌）、修改口令（其他设备立即失效）、口令访问 / 公开访问切换、IP 登录限流、`HttpOnly + Secure + SameSite` Cookie、CSRF 校验。
- **界面与交互**：暗色主题、项目树展开/收起、侧栏折叠把手、分屏拖拽调宽、源码区行号、大纲分级配色、工具栏悬停提示等。

## 目录

```
demo/notes/
├── index.html            # 单文件前端（HTML + CSS + JS）
├── logo.png              # 站点与登录卡片 logo（可自行替换）
├── api/index.php         # PHP 单入口 API
├── nginx.conf.example    # Nginx + PHP-FPM 示例配置
└── preview.png           # 界面预览
```

## 部署概要

1. **构建 Vditor**：将 Vditor 的 `dist/` 放到站点 `/vditor/dist/`（前端引用 `/vditor/dist/index.css` 与 `/vditor/dist/index.min.js`）。
2. **部署站点**：将 `index.html`、`logo.png`、`api/index.php` 放到站点根目录（如 `/var/www/vditor-notes`）。
3. **准备数据目录**（位于站点根目录之外）：
   ```bash
   mkdir -p /var/www/vditor-notes-data
   chown www-data:www-data /var/www/vditor-notes-data
   chmod 700 /var/www/vditor-notes-data
   php -r '$h = password_hash("你的访问口令", PASSWORD_DEFAULT);
     file_put_contents("/var/www/vditor-notes-data/config.php",
       "<?php\nreturn [\"pass_hash\" => " . var_export($h, true) . "];\n");'
   ```
   默认数据目录为站点根目录的上级 `vditor-notes-data`，也可通过环境变量 `MVD_DATA_DIR` 指定（PHP-FPM 需传递该变量）。
4. **Nginx + PHP-FPM 8.2**：参考 `nginx.conf.example`，按实际域名、证书路径、站点目录与 PHP-FPM socket 修改；仅 `/api/index.php` 转发 PHP，其余 `.php` 返回 404。
5. **首次访问**：输入访问口令登录后会自动创建「默认项目」与欢迎文档；右上角「口令设置」可改口令或切换公开访问。

## 安全提示

- 这是单用户示例，公开访问模式下任何拿到链接的人都可以查看、编辑和删除文档；确认不需要口令保护时再切换。
- 口令哈希、会话、上传文件均在数据目录内；请限制该目录权限并做好备份。
- 生产使用请启用 HTTPS（配置中已包含 HSTS 与 80 → 443 跳转）。

## 预览

![Vditor Notes 预览](preview.png)
