<?php
/**
 * Vditor Notes - self-hosted personal backend
 * Single-entry API: /api/index.php?action=xxx
 * Data directory (default: <parent of web root>/vditor-notes-data, override with MVD_DATA_DIR)
 *
 * Layout: projects/<id>.json  {id,name,created,updated}
 *         docs/<id>.json      {id,projectId,title,content,created,updated}
 *         uploads/<random>.<ext>
 */
declare(strict_types=1);

define('DATA_DIR', rtrim(getenv('MVD_DATA_DIR') ?: dirname(__DIR__, 2) . '/vditor-notes-data', '/'));

const REMEMBER_DAYS = 30;                       // 保持登录有效期（天）
const REMEMBER_COOKIE = 'mvd_remember';
const SESSION_IDLE_REMEMBER = 30 * 86400;       // 保持登录的会话空闲上限
const SESSION_IDLE_SHORT = 12 * 3600;           // 未勾选保持登录：12 小时无操作过期

$CFG = require DATA_DIR . '/config.php';

ini_set('display_errors', '0');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');

/* ---------------------------------------------------------------- helpers */

function json_out(array $data, int $code = 200): never
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(string $msg, int $code = 400): never
{
    json_out(['ok' => false, 'msg' => $msg], $code);
}

function body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '' || strlen($raw) > 6 * 1024 * 1024) {
        return [];
    }
    $d = json_decode($raw, true);
    return is_array($d) ? $d : [];
}

function clean_title(string $t, string $fallback = '未命名文档', int $max = 80): string
{
    $t = strip_tags($t);
    if (!mb_check_encoding($t, 'UTF-8')) {
        $t = mb_convert_encoding($t, 'UTF-8', 'GB18030');
    }
    $t = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $t) ?? '';
    $t = trim(preg_replace('/\s+/u', ' ', $t) ?? '');
    if (mb_strlen($t) > $max) {
        $t = mb_substr($t, 0, $max);
    }
    return $t === '' ? $fallback : $t;
}

function check_id(string $id): string
{
    if (!preg_match('/^[a-f0-9]{16}$/', $id)) {
        fail('无效的 ID', 400);
    }
    return $id;
}

function atomic_write_text(string $path, string $text, int $mode = 0600): void
{
    $tmp = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (file_put_contents($tmp, $text, LOCK_EX) === false) {
        @unlink($tmp);
        fail('写入失败，请检查目录权限', 500);
    }
    @chmod($tmp, $mode);
    if (!rename($tmp, $path)) {
        @unlink($tmp);
        fail('保存失败', 500);
    }
    clearstatcache(true, $path);
    if (function_exists('opcache_invalidate')) {
        @opcache_invalidate($path, true);
    }
}

function atomic_write(string $path, array $data): void
{
    $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        fail('写入失败', 500);
    }
    atomic_write_text($path, $json);
}

/** 当前访问方式：'passcode'（默认，需口令）或 'public'（公开访问，无需口令）。 */
function access_mode(): string
{
    global $CFG;
    return (($CFG['access'] ?? 'passcode') === 'public') ? 'public' : 'passcode';
}

/**
 * 重写 config.php：只保存口令哈希与访问方式。
 * pass_hash 为口令哈希，access 为 'passcode' | 'public'。
 */
function write_config(string $hash, string $access): void
{
    $access = $access === 'public' ? 'public' : 'passcode';
    $content = "<?php\nreturn ['pass_hash' => " . var_export($hash, true)
        . ", 'access' => " . var_export($access, true) . "];\n";
    atomic_write_text(DATA_DIR . '/config.php', $content, 0600);
}

/** Rewrite config.php with a new passcode hash (keeps the current access mode). */
function write_pass_hash(string $hash): void
{
    write_config($hash, access_mode());
}

/* ---------------------------------------------------------------- projects */

function projects_dir(): string
{
    return DATA_DIR . '/projects';
}

function project_path(string $id): string
{
    return projects_dir() . '/' . $id . '.json';
}

function read_project(string $id): ?array
{
    if (!preg_match('/^[a-f0-9]{16}$/', $id)) {
        return null;
    }
    $p = project_path($id);
    if (!is_file($p)) {
        return null;
    }
    $d = json_decode((string)file_get_contents($p), true);
    if (!is_array($d) || ($d['id'] ?? '') !== $id) {
        return null;
    }
    return [
        'id'      => $id,
        'name'    => (string)($d['name'] ?? '未命名项目'),
        'created' => (int)($d['created'] ?? 0),
        'updated' => (int)($d['updated'] ?? 0),
    ];
}

function write_project(array $p): void
{
    atomic_write(project_path($p['id']), $p);
}

function new_project(string $name): array
{
    $now = time();
    $p = [
        'id'      => bin2hex(random_bytes(8)),
        'name'    => clean_title($name, '未命名项目', 60),
        'created' => $now,
        'updated' => $now,
    ];
    if (!is_dir(projects_dir())) {
        @mkdir(projects_dir(), 0700, true);
    }
    write_project($p);
    return $p;
}

function list_projects(): array
{
    if (!is_dir(projects_dir())) {
        return [];
    }
    $out = [];
    foreach (glob(projects_dir() . '/*.json') ?: [] as $f) {
        $d = json_decode((string)file_get_contents($f), true);
        if (!is_array($d) || empty($d['id']) || !preg_match('/^[a-f0-9]{16}$/', (string)$d['id'])) {
            continue;
        }
        $out[] = [
            'id'      => (string)$d['id'],
            'name'    => (string)($d['name'] ?? '未命名项目'),
            'created' => (int)($d['created'] ?? 0),
            'updated' => (int)($d['updated'] ?? 0),
        ];
    }
    usort($out, fn($a, $b) => [$a['created'], $a['id']] <=> [$b['created'], $b['id']]);
    return $out;
}

/** Make sure at least one project exists; returns the project list. */
function ensure_projects(): array
{
    $ps = list_projects();
    if (!$ps) {
        $ps = [new_project('默认项目')];
    }
    return $ps;
}

/** Docs created before the project feature (or with unknown project) go to the first project. */
function migrate_orphan_docs(array $projects): void
{
    if (!$projects) {
        return;
    }
    $ids = array_column($projects, 'id');
    $default = $ids[0];
    foreach (glob(DATA_DIR . '/docs/*.json') ?: [] as $f) {
        $d = json_decode((string)file_get_contents($f), true);
        if (!is_array($d) || empty($d['id'])) {
            continue;
        }
        $pid = (string)($d['projectId'] ?? '');
        if ($pid === '' || !in_array($pid, $ids, true)) {
            $d['projectId'] = $default;
            file_put_contents($f, json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
            @chmod($f, 0600);
        }
    }
}

function resolve_project_id(?string $pid): string
{
    $pid = (string)$pid;
    if ($pid !== '' && read_project($pid)) {
        return $pid;
    }
    $ps = ensure_projects();
    return $ps[0]['id'];
}

/* ---------------------------------------------------------------- docs */

function doc_path(string $id): string
{
    return DATA_DIR . '/docs/' . $id . '.json';
}

function read_doc(string $id): ?array
{
    $p = doc_path($id);
    if (!is_file($p)) {
        return null;
    }
    $raw = file_get_contents($p);
    $d = $raw === false ? null : json_decode($raw, true);
    if (!is_array($d) || ($d['id'] ?? '') !== $id) {
        return null;
    }
    return [
        'id'        => $id,
        'projectId' => (string)($d['projectId'] ?? ''),
        'title'     => (string)($d['title'] ?? '未命名文档'),
        'content'   => (string)($d['content'] ?? ''),
        'created'   => (int)($d['created'] ?? 0),
        'updated'   => (int)($d['updated'] ?? 0),
    ];
}

function write_doc(array $doc): void
{
    atomic_write(doc_path($doc['id']), $doc);
}

function new_doc(string $title, string $content, string $projectId): array
{
    $now = time();
    $doc = [
        'id'        => bin2hex(random_bytes(8)),
        'projectId' => $projectId,
        'title'     => clean_title($title, '未命名文档', 80),
        'content'   => $content,
        'created'   => $now,
        'updated'   => $now,
    ];
    write_doc($doc);
    return $doc;
}

function list_docs(): array
{
    $files = glob(DATA_DIR . '/docs/*.json') ?: [];
    $out = [];
    foreach ($files as $f) {
        $raw = file_get_contents($f);
        $d = $raw === false ? null : json_decode($raw, true);
        if (!is_array($d) || empty($d['id'])) {
            continue;
        }
        $out[] = [
            'id'        => (string)$d['id'],
            'projectId' => (string)($d['projectId'] ?? ''),
            'title'     => (string)($d['title'] ?? '未命名文档'),
            'created'   => (int)($d['created'] ?? 0),
            'updated'   => (int)($d['updated'] ?? 0),
        ];
    }
    usort($out, fn($a, $b) => $b['updated'] <=> $a['updated']);
    return $out;
}

/* ---------------------------------------------------------------- session */

$sessDir = DATA_DIR . '/sessions';
if (!is_dir($sessDir)) {
    @mkdir($sessDir, 0700, true);
}
ini_set('session.save_path', $sessDir);
ini_set('session.gc_maxlifetime', (string)((REMEMBER_DAYS + 1) * 86400));
ini_set('session.use_strict_mode', '1');
ini_set('session.cookie_httponly', '1');
ini_set('session.cookie_secure', '1');
ini_set('session.cookie_samesite', 'Lax');
session_name('mvd_sid');
# 默认只在浏览器会话内有效；勾选「保持登录」时登录流程会改发持久化 Cookie
session_set_cookie_params([
    'lifetime' => 0,
    'path'     => '/',
    'secure'   => true,
    'httponly' => true,
    'samesite' => 'Lax',
]);
session_start();

function authed(): bool
{
    // 公开访问：无需口令，任何人直接使用
    if (access_mode() === 'public') {
        return true;
    }
    if (empty($_SESSION['auth'])) {
        return false;
    }
    $idle = !empty($_SESSION['remember']) ? SESSION_IDLE_REMEMBER : SESSION_IDLE_SHORT;
    if (time() - (int)($_SESSION['seen'] ?? 0) > $idle) {
        return false;
    }
    $_SESSION['seen'] = time();
    return true;
}

function require_auth(bool $post = false): void
{
    // 公开访问：所有接口开放（没有可被冒用的登录态，CSRF 校验仅适用于口令会话）
    if (access_mode() === 'public') {
        return;
    }
    if (!authed()) {
        json_out(['ok' => false, 'msg' => '未登录或登录已过期'], 401);
    }
    if ($post) {
        $h = $_SERVER['HTTP_X_CSRF'] ?? '';
        $s = (string)($_SESSION['csrf'] ?? '');
        if ($s === '' || !is_string($h) || !hash_equals($s, $h)) {
            json_out(['ok' => false, 'msg' => 'CSRF 校验失败，请刷新页面后重试'], 403);
        }
    }
}

/* ---------------------------------------------------------------- remember-me tokens */

function tokens_path(): string
{
    return DATA_DIR . '/tokens.json';
}

function load_tokens(): array
{
    $p = tokens_path();
    if (!is_file($p)) {
        return [];
    }
    $d = json_decode((string)file_get_contents($p), true);
    return is_array($d) ? $d : [];
}

function save_tokens(array $tokens): void
{
    $now = time();
    foreach ($tokens as $k => $v) {
        if (!is_array($v) || (int)($v['expires'] ?? 0) <= $now) {
            unset($tokens[$k]);
        }
    }
    atomic_write_text(tokens_path(), json_encode($tokens ?: new stdClass(), JSON_UNESCAPED_SLASHES));
}

function remember_cookie_opts(int $expires): array
{
    return [
        'expires'  => $expires,
        'path'     => '/',
        'secure'   => true,
        'httponly' => true,
        'samesite' => 'Lax',
    ];
}

function remember_expiry(): int
{
    return time() + REMEMBER_DAYS * 86400;
}

/** Issue a fresh remember token for this browser (only its sha256 hash is stored). */
function issue_remember_token(): void
{
    $expires = remember_expiry();
    $token = bin2hex(random_bytes(32));
    $tokens = load_tokens();
    $tokens[hash('sha256', $token)] = ['expires' => $expires, 'created' => time()];
    save_tokens($tokens);
    setcookie(REMEMBER_COOKIE, $token, remember_cookie_opts($expires));
}

function clear_remember_cookie(): void
{
    setcookie(REMEMBER_COOKIE, '', remember_cookie_opts(time() - 86400));
}

/** Revoke the remember token of the current browser and clear its cookie. */
function revoke_remember_cookie(): void
{
    $tok = (string)($_COOKIE[REMEMBER_COOKIE] ?? '');
    if (preg_match('/^[a-f0-9]{64}$/', $tok)) {
        $tokens = load_tokens();
        $key = hash('sha256', $tok);
        if (isset($tokens[$key])) {
            unset($tokens[$key]);
            save_tokens($tokens);
        }
    }
    clear_remember_cookie();
}

/** If the session is missing/expired but a valid remember token exists, sign in again. */
function try_remember_login(): bool
{
    $tok = (string)($_COOKIE[REMEMBER_COOKIE] ?? '');
    if (!preg_match('/^[a-f0-9]{64}$/', $tok)) {
        return false;
    }
    $tokens = load_tokens();
    $key = hash('sha256', $tok);
    $rec = $tokens[$key] ?? null;
    if (!is_array($rec) || (int)($rec['expires'] ?? 0) <= time()) {
        unset($tokens[$key]);
        save_tokens($tokens);
        clear_remember_cookie();
        return false;
    }

    session_regenerate_id(true);
    $_SESSION = [
        'auth'     => true,
        'remember' => true,
        'seen'     => time(),
        'csrf'     => bin2hex(random_bytes(16)),
    ];
    setcookie(session_name(), session_id(), remember_cookie_opts(remember_expiry()));

    // 令牌轮换：旧令牌立即作废
    unset($tokens[$key]);
    save_tokens($tokens);
    issue_remember_token();
    return true;
}

/* ---------------------------------------------------------------- login throttle */

function throttle_path(): string
{
    return DATA_DIR . '/throttle.json';
}

function load_throttle(): array
{
    $p = throttle_path();
    if (!is_file($p)) {
        return [];
    }
    $d = json_decode((string)file_get_contents($p), true);
    return is_array($d) ? $d : [];
}

function save_throttle(array $data): void
{
    $now = time();
    foreach ($data as $k => $v) {
        if (($v['lock_until'] ?? 0) < $now && $now - (int)($v['first'] ?? 0) > 1800) {
            unset($data[$k]);
        }
    }
    @file_put_contents(throttle_path(), json_encode($data), LOCK_EX);
    @chmod(throttle_path(), 0600);
}

function client_ip(): string
{
    return (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
}

/** Returns [all, rec]; fails with 429 when this IP is locked. */
function throttle_begin(string $ip): array
{
    $all = load_throttle();
    $rec = $all[$ip] ?? ['fails' => 0, 'first' => 0, 'lock_until' => 0];
    $now = time();
    if ((int)($rec['lock_until'] ?? 0) > $now) {
        $min = (int)ceil(((int)$rec['lock_until'] - $now) / 60);
        fail("尝试次数过多，请 {$min} 分钟后再试", 429);
    }
    return [$all, $rec];
}

function throttle_record_fail(string $ip, array $all, array $rec, string $msg, int $code = 401): never
{
    $now = time();
    if ($now - (int)($rec['first'] ?? 0) > 900) {
        $rec['fails'] = 0;
        $rec['first'] = $now;
    }
    $rec['fails'] = (int)($rec['fails'] ?? 0) + 1;
    if ($rec['fails'] >= 5) {
        $rec['fails'] = 0;
        $rec['first'] = $now;
        $rec['lock_until'] = $now + 600;
        $all[$ip] = $rec;
        save_throttle($all);
        fail('尝试次数过多，已锁定 10 分钟', 429);
    }
    $all[$ip] = $rec;
    save_throttle($all);
    usleep(300000);
    $left = 5 - (int)$rec['fails'];
    fail("{$msg}（还可尝试 {$left} 次）", $code);
}

function throttle_clear(string $ip): void
{
    $all = load_throttle();
    if (isset($all[$ip])) {
        unset($all[$ip]);
        save_throttle($all);
    }
}

/* ---------------------------------------------------------------- actions */

$action = (string)($_GET['action'] ?? '');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

switch ($action) {

    case 'me': {
        if (access_mode() === 'public') {
            // 公开访问：无需登录直接进入
            json_out(['ok' => true, 'csrf' => '', 'mode' => 'public', 'public' => true, 'remember' => false]);
        }
        if (!authed() && !try_remember_login()) {
            json_out(['ok' => false, 'msg' => '未登录'], 401);
        }
        if (empty($_SESSION['csrf'])) {
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
        }
        json_out(['ok' => true, 'csrf' => $_SESSION['csrf'], 'mode' => 'passcode', 'public' => false, 'remember' => !empty($_SESSION['remember'])]);
    }

    case 'login': {
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $ip = client_ip();
        [$all, $rec] = throttle_begin($ip);
        $now = time();

        $in = body();
        $pass = $in['passcode'] ?? '';
        if (!is_string($pass) || $pass === '' || strlen($pass) > 200) {
            fail('请输入访问口令', 400);
        }
        $remember = !empty($in['remember']);

        if (!password_verify($pass, (string)$CFG['pass_hash'])) {
            throttle_record_fail($ip, $all, $rec, '口令不正确');
        }

        throttle_clear($ip);
        session_regenerate_id(true);
        $_SESSION = [
            'auth'     => true,
            'remember' => $remember,
            'seen'     => time(),
            'csrf'     => bin2hex(random_bytes(16)),
        ];
        // 该浏览器之前可能残留长期令牌：先撤销，勾选保持登录时再签发新的
        revoke_remember_cookie();
        if ($remember) {
            setcookie(session_name(), session_id(), remember_cookie_opts(remember_expiry()));
            issue_remember_token();
        }
        json_out(['ok' => true, 'csrf' => $_SESSION['csrf'], 'remember' => $remember]);
    }

    case 'logout': {
        if (access_mode() !== 'public' && authed()) {
            $h = $_SERVER['HTTP_X_CSRF'] ?? '';
            $s = (string)($_SESSION['csrf'] ?? '');
            if ($s === '' || !is_string($h) || !hash_equals($s, $h)) {
                fail('CSRF 校验失败，请刷新页面后重试', 403);
            }
        }
        revoke_remember_cookie();
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000, $p['path'], $p['domain'], $p['secure'], $p['httponly']);
        }
        session_destroy();
        json_out(['ok' => true]);
    }

    case 'access': {
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $in = body();
        $mode = (string)($in['mode'] ?? '');
        if ($mode !== 'public' && $mode !== 'passcode') {
            fail('无效的访问方式', 400);
        }
        $curMode = access_mode();

        if ($mode === 'passcode' && $curMode === 'public') {
            // 公开 → 口令：必须验证当前口令并计入限流，避免任何人把站点锁住
            $ip = client_ip();
            [$all, $rec] = throttle_begin($ip);
            $pass = $in['passcode'] ?? '';
            if (!is_string($pass) || $pass === '' || strlen($pass) > 200) {
                fail('请输入当前口令', 400);
            }
            if (!password_verify($pass, (string)$CFG['pass_hash'])) {
                throttle_record_fail($ip, $all, $rec, '当前口令不正确', 403);
            }
            throttle_clear($ip);
        } elseif ($mode === 'public' && $curMode === 'passcode') {
            // 口令 → 公开：必须已登录
            if (!authed()) {
                json_out(['ok' => false, 'msg' => '未登录或登录已过期'], 401);
            }
            $h = $_SERVER['HTTP_X_CSRF'] ?? '';
            $s = (string)($_SESSION['csrf'] ?? '');
            if ($s === '' || !is_string($h) || !hash_equals($s, $h)) {
                fail('CSRF 校验失败，请刷新页面后重试', 403);
            }
        }

        if ($mode !== $curMode) {
            write_config((string)$CFG['pass_hash'], $mode);
            $CFG['access'] = $mode;
        }

        if ($mode === 'passcode') {
            // 从公开切换为口令访问后，让当前设备直接保持登录状态
            if (!authed()) {
                session_regenerate_id(true);
                $_SESSION = [
                    'auth'     => true,
                    'remember' => false,
                    'seen'     => time(),
                    'csrf'     => bin2hex(random_bytes(16)),
                ];
            } elseif (empty($_SESSION['csrf'])) {
                $_SESSION['csrf'] = bin2hex(random_bytes(16));
            }
        }
        json_out([
            'ok'     => true,
            'mode'   => $mode,
            'public' => $mode === 'public',
            'csrf'   => (string)($_SESSION['csrf'] ?? ''),
        ]);
    }

    case 'change_passcode': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $ip = client_ip();
        [$all, $rec] = throttle_begin($ip);

        $in = body();
        $current = $in['current'] ?? '';
        $new = $in['new'] ?? '';
        if (!is_string($current) || $current === '' || strlen($current) > 200) {
            fail('请输入当前口令', 400);
        }
        if (!is_string($new)) {
            fail('请输入新口令', 400);
        }
        if (trim($new) !== $new) {
            fail('新口令首尾不能包含空白字符', 400);
        }
        $newLen = mb_strlen($new, 'UTF-8');
        if ($newLen < 8) {
            fail('新口令至少 8 位', 400);
        }
        if ($newLen > 64 || strlen($new) > 72) {
            fail('新口令过长（最多 64 位）', 400);
        }
        if (!password_verify($current, (string)$CFG['pass_hash'])) {
            // 错误的当前口令不计入 CSRF 之外的信息泄露，走独立 403，方便前端直接提示
            throttle_record_fail($ip, $all, $rec, '当前口令不正确', 403);
        }
        if (hash_equals($current, $new)) {
            fail('新口令不能与当前口令相同', 400);
        }

        $hash = password_hash($new, PASSWORD_DEFAULT);
        if (!is_string($hash) || $hash === '') {
            fail('生成口令失败，请重试', 500);
        }
        write_pass_hash($hash);
        $CFG['pass_hash'] = $hash;

        // 让其他设备上的登录状态全部失效：销毁其他会话文件、撤销全部长期令牌
        $wasRemember = !empty($_SESSION['remember']);
        save_tokens([]);
        throttle_clear($ip);

        session_regenerate_id(true);
        $_SESSION = [
            'auth'     => true,
            'remember' => $wasRemember,
            'seen'     => time(),
            'csrf'     => bin2hex(random_bytes(16)),
        ];
        if ($wasRemember) {
            setcookie(session_name(), session_id(), remember_cookie_opts(remember_expiry()));
            issue_remember_token();
        } else {
            clear_remember_cookie();
        }
        $myFile = 'sess_' . session_id();
        foreach (glob($sessDir . '/sess_*') ?: [] as $f) {
            if (basename($f) !== $myFile) {
                @unlink($f);
            }
        }
        json_out(['ok' => true, 'csrf' => $_SESSION['csrf'], 'remember' => $wasRemember]);
    }

    /* ---------------- tree: projects + all docs (no content) ---------------- */

    case 'list': {
        require_auth();
        $projects = ensure_projects();
        migrate_orphan_docs($projects);
        json_out(['ok' => true, 'projects' => $projects, 'docs' => list_docs()]);
    }

    /* ---------------- projects ---------------- */

    case 'create_project': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $in = body();
        $name = clean_title((string)($in['name'] ?? ''), '未命名项目', 60);
        $p = new_project($name);
        json_out(['ok' => true, 'project' => $p]);
    }

    case 'rename_project': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $in = body();
        $id = check_id((string)($in['id'] ?? ''));
        $p = read_project($id);
        if (!$p) {
            fail('项目不存在', 404);
        }
        $p['name'] = clean_title((string)($in['name'] ?? ''), '未命名项目', 60);
        $p['updated'] = time();
        write_project($p);
        json_out(['ok' => true, 'project' => $p]);
    }

    case 'delete_project': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $in = body();
        $id = check_id((string)($in['id'] ?? ''));
        $p = read_project($id);
        if (!$p) {
            fail('项目不存在', 404);
        }
        if (count(list_projects()) <= 1) {
            fail('至少保留一个项目', 400);
        }
        // cascade delete docs in this project
        $deleted = 0;
        foreach (glob(DATA_DIR . '/docs/*.json') ?: [] as $f) {
            $d = json_decode((string)file_get_contents($f), true);
            if (is_array($d) && (($d['projectId'] ?? '') === $id)) {
                @unlink($f);
                $deleted++;
            }
        }
        @unlink(project_path($id));
        json_out(['ok' => true, 'deletedDocs' => $deleted]);
    }

    /* ---------------- docs ---------------- */

    case 'get': {
        require_auth();
        $id = check_id((string)($_GET['id'] ?? ''));
        $doc = read_doc($id);
        if (!$doc) {
            fail('文档不存在', 404);
        }
        json_out(['ok' => true, 'doc' => $doc]);
    }

    case 'create': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $in = body();
        $title = (string)($in['title'] ?? '未命名文档');
        $content = (string)($in['content'] ?? '');
        if (strlen($content) > 5 * 1024 * 1024) {
            fail('内容过大（上限 5MB）', 413);
        }
        $pid = resolve_project_id(isset($in['projectId']) ? (string)$in['projectId'] : '');
        $doc = new_doc($title, $content, $pid);
        json_out(['ok' => true, 'doc' => $doc]);
    }

    case 'save': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $in = body();
        $id = check_id((string)($in['id'] ?? ''));
        $doc = read_doc($id);
        if (!$doc) {
            fail('文档不存在', 404);
        }
        $content = $in['content'] ?? null;
        if (!is_string($content)) {
            fail('缺少 content', 400);
        }
        if (strlen($content) > 5 * 1024 * 1024) {
            fail('内容过大（上限 5MB）', 413);
        }
        if (isset($in['title'])) {
            $doc['title'] = clean_title((string)$in['title'], '未命名文档', 80);
        }
        $doc['content'] = $content;
        $doc['updated'] = time();
        write_doc($doc);
        json_out(['ok' => true, 'updated' => $doc['updated'], 'title' => $doc['title']]);
    }

    case 'rename': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $in = body();
        $id = check_id((string)($in['id'] ?? ''));
        $doc = read_doc($id);
        if (!$doc) {
            fail('文档不存在', 404);
        }
        $doc['title'] = clean_title((string)($in['title'] ?? ''), '未命名文档', 80);
        $doc['updated'] = time();
        write_doc($doc);
        json_out(['ok' => true, 'title' => $doc['title'], 'updated' => $doc['updated']]);
    }

    case 'delete': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $in = body();
        $id = check_id((string)($in['id'] ?? ''));
        $p = doc_path($id);
        if (!is_file($p)) {
            fail('文档不存在', 404);
        }
        @unlink($p);
        json_out(['ok' => true]);
    }

    case 'import_md': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $file = $_FILES['file'] ?? null;
        if (!is_array($file) || is_array($file['name']) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            fail('上传失败：未收到文件或文件过大', 400);
        }
        if ((int)$file['size'] > 2 * 1024 * 1024) {
            fail('Markdown 文件不能超过 2MB', 413);
        }
        if (!is_uploaded_file((string)$file['tmp_name'])) {
            fail('非法的上传文件', 400);
        }
        $orig = (string)$file['name'];
        $ext = strtolower(pathinfo($orig, PATHINFO_EXTENSION));
        if (!in_array($ext, ['md', 'markdown', 'mdown', 'txt'], true)) {
            fail('仅支持 .md / .markdown / .txt 文件', 400);
        }
        $content = (string)file_get_contents((string)$file['tmp_name']);
        if (strlen($content) > 2 * 1024 * 1024) {
            fail('Markdown 文件不能超过 2MB', 413);
        }
        if (str_starts_with($content, "\xEF\xBB\xBF")) {
            $content = substr($content, 3);
        }
        if ($content !== '' && !mb_check_encoding($content, 'UTF-8')) {
            $content = mb_convert_encoding($content, 'UTF-8', 'GB18030');
        }
        $title = pathinfo($orig, PATHINFO_FILENAME);
        $pid = resolve_project_id((string)($_POST['projectId'] ?? ''));
        $doc = new_doc($title !== '' ? $title : '导入的文档', $content, $pid);
        json_out(['ok' => true, 'doc' => $doc]);
    }

    case 'upload': {
        require_auth(true);
        if ($method !== 'POST') {
            fail('Method Not Allowed', 405);
        }
        $dir = DATA_DIR . '/uploads';
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
        }
        $allowed = [
            'png'  => IMAGETYPE_PNG,
            'jpg'  => IMAGETYPE_JPEG,
            'jpeg' => IMAGETYPE_JPEG,
            'gif'  => IMAGETYPE_GIF,
            'webp' => IMAGETYPE_WEBP,
        ];
        $succMap = [];
        $errFiles = [];

        $files = [];
        foreach ($_FILES as $f) {
            if (!is_array($f) || !isset($f['name'])) {
                continue;
            }
            if (is_array($f['name'])) {
                foreach ($f['name'] as $i => $n) {
                    $files[] = [
                        'name'     => (string)$n,
                        'tmp_name' => (string)($f['tmp_name'][$i] ?? ''),
                        'error'    => (int)($f['error'][$i] ?? UPLOAD_ERR_NO_FILE),
                        'size'     => (int)($f['size'][$i] ?? 0),
                    ];
                }
            } else {
                $files[] = $f;
            }
        }

        if (!$files) {
            json_out(['msg' => '没有收到文件', 'code' => 1, 'data' => ['errFiles' => [], 'succMap' => new stdClass()]]);
        }

        foreach ($files as $f) {
            $name = (string)$f['name'];
            if (($f['error'] ?? 1) !== UPLOAD_ERR_OK || !is_uploaded_file((string)$f['tmp_name'])) {
                $errFiles[] = $name;
                continue;
            }
            if ((int)$f['size'] > 10 * 1024 * 1024) {
                $errFiles[] = $name;
                continue;
            }
            $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
            if (!isset($allowed[$ext])) {
                $errFiles[] = $name;
                continue;
            }
            $info = @getimagesize((string)$f['tmp_name']);
            if ($info === false || (int)$info[2] !== $allowed[$ext]) {
                $errFiles[] = $name;
                continue;
            }
            $newName = bin2hex(random_bytes(10)) . '.' . $ext;
            $dest = $dir . '/' . $newName;
            if (!@move_uploaded_file((string)$f['tmp_name'], $dest)) {
                $errFiles[] = $name;
                continue;
            }
            @chmod($dest, 0600);
            $succMap[$name] = '/api/index.php?action=asset&name=' . $newName;
        }

        json_out([
            'msg'  => $errFiles ? '部分文件上传失败' : '',
            'code' => 0,
            'data' => [
                'errFiles' => $errFiles,
                'succMap'  => $succMap ?: new stdClass(),
            ],
        ]);
    }

    case 'asset': {
        require_auth();
        $name = (string)($_GET['name'] ?? '');
        if (!preg_match('/^[a-f0-9]{20}\.(png|jpe?g|gif|webp)$/', $name)) {
            fail('文件不存在', 404);
        }
        $path = DATA_DIR . '/uploads/' . $name;
        if (!is_file($path)) {
            fail('文件不存在', 404);
        }
        $info = @getimagesize($path);
        $mimes = [
            IMAGETYPE_PNG  => 'image/png',
            IMAGETYPE_JPEG => 'image/jpeg',
            IMAGETYPE_GIF  => 'image/gif',
            IMAGETYPE_WEBP => 'image/webp',
        ];
        if ($info === false || !isset($mimes[(int)$info[2]])) {
            fail('文件不存在', 404);
        }
        $mime = $mimes[(int)$info[2]];
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . filesize($path));
        header('Cache-Control: private, max-age=86400, immutable');
        header('Content-Disposition: inline');
        header("Content-Security-Policy: default-src 'none'; sandbox");
        readfile($path);
        exit;
    }

    default:
        fail('未知操作', 404);
}
