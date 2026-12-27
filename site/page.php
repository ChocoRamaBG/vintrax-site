<?php
declare(strict_types=1);

// Delivers prerendered HTML. No database, VIN lookup or remote request runs here.
function vintrax_page_response(string $requestUri, string $root, string $nonce): array {
    $routes = json_decode((string) @file_get_contents($root . '/data/page-routes.json'), true);
    if (!is_array($routes)) return ['status' => 503, 'headers' => ['Retry-After' => '300'], 'body' => 'The site update is incomplete. Please try again shortly.'];
    $path = rawurldecode((string) (parse_url($requestUri, PHP_URL_PATH) ?: '/'));
    $stem = preg_replace('~/index\.html$~', '', $path);
    $canonical = rtrim($stem, '/') . '/';
    $known = isset($routes[$canonical]);
    if ($known && $path !== $canonical) return ['status' => 301, 'headers' => ['Location' => $canonical], 'body' => ''];
    $file = $known ? $routes[$canonical] : (str_starts_with($path, '/en/') || $path === '/en' ? '404-en.html' : '404.html');
    // The manifest contains relative build paths; never open a requested path.
    if (!is_string($file) || !preg_match('~^(?:[a-z0-9-]+/)*[a-z0-9-]+\.html$~D', $file)) return ['status' => 503, 'headers' => [], 'body' => 'Page unavailable.'];
    $body = @file_get_contents($root . '/' . $file);
    if ($body === false) return ['status' => 503, 'headers' => ['Retry-After' => '300'], 'body' => 'The site update is incomplete. Please try again shortly.'];
    $config = json_decode((string) @file_get_contents($root . '/data/ads-config.json'), true) ?: [];
    $publisher = ($config['provider'] ?? '') === 'adsense' && preg_match('/^ca-pub-\d{16}$/D', (string) ($config['client'] ?? '')) ? $config['client'] : null;
    $ads = ($config['enabled'] ?? false) === true && $publisher !== null && $known;
    $policy = "default-src 'self'; script-src 'nonce-$nonce' 'strict-dynamic'" . ($ads ? " 'unsafe-eval'" : '') . "; " .
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; " .
        "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'; " .
        (($ads || $publisher !== null) ? "connect-src 'self' https:; img-src 'self' data: https:; frame-src https:; " :
        "connect-src 'self' https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://*.googletagmanager.com https://fundingchoicesmessages.google.com https://*.google.com https://*.gstatic.com; img-src 'self' data: https://*.google-analytics.com https://www.googletagmanager.com https://*.googletagmanager.com https://fundingchoicesmessages.google.com https://*.google.com https://*.gstatic.com https://*.googleusercontent.com; frame-src https://fundingchoicesmessages.google.com https://*.google.com; ");
    // HTTPS is already provided by the domain; do not upgrade localhost previews.
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') $policy .= 'upgrade-insecure-requests;';
    $body = preg_replace('/<script\b/i', '<script nonce="' . $nonce . '"', $body);
    $body = preg_replace('/<link\b(?=[^>]*rel="modulepreload")/i', '<link nonce="' . $nonce . '"', $body);
    if ($publisher && $known) $body = str_replace('</head>', '<meta name="google-adsense-account" content="' . $publisher . '"></head>', $body);
    $headers = ['Content-Type' => 'text/html; charset=UTF-8', 'Cache-Control' => 'no-store', 'Content-Security-Policy' => $policy,
        'X-Content-Type-Options' => 'nosniff', 'Referrer-Policy' => 'strict-origin-when-cross-origin'];
    if (!$known) $headers['X-Robots-Tag'] = 'noindex';
    return ['status' => $known ? 200 : 404, 'headers' => $headers, 'body' => $body];
}

if (!defined('VINTRAX_PAGE_TEST')) {
    // The same file can be used as a PHP local-preview router.
    if (PHP_SAPI === 'cli-server') {
        $path = (string) parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
        $asset = realpath(__DIR__ . $path);
        $allowedApi = preg_match('~^/api/(check-vin|check-insurance|decode-vin|check-recalls|check-plate)\.php$~D', $path);
        if ($allowedApi || ($asset && str_starts_with($asset, __DIR__ . DIRECTORY_SEPARATOR) && is_file($asset) && preg_match('/\.(js|css|svg|webp|png|json|xml|txt)$/D', $path))) return false;
    }
    if (!in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)) {
        http_response_code(405); header('Allow: GET, HEAD'); exit;
    }
    $response = vintrax_page_response($_SERVER['REQUEST_URI'] ?? '/', __DIR__, base64_encode(random_bytes(24)));
    http_response_code($response['status']);
    foreach ($response['headers'] as $key => $value) header($key . ': ' . $value);
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'HEAD') echo $response['body'];
}
