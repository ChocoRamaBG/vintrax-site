<?php
declare(strict_types=1);

// Short promotion links: /g/<code>/ sends the visitor to the homepage with
// campaign tags, so Analytics can tell which Facebook group they came from.
$code = strtolower((string)($_GET['c'] ?? ''));
if (!preg_match('/^[a-z0-9-]{1,40}$/', $code)) {
    $code = 'unknown';
}

header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');
header('Location: /?utm_source=facebook&utm_medium=group&utm_campaign=' . $code, true, 302);
exit;
