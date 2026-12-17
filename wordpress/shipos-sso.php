<?php
/**
 * Plugin Name: ShipOS WordPress SSO
 * Description: Issues short-lived, signed ShipOS role assertions for logged-in Echoboard HQ members.
 * Version: 0.1.0
 * License: MIT
 */

defined('ABSPATH') || exit;

// Host-owned secret file, outside the repository and document root.
if (!defined('SHIPOS_SSO_SECRET') && is_readable('/etc/echoboardhq-wordpress/shipos-sso.php')) {
    require '/etc/echoboardhq-wordpress/shipos-sso.php';
}

function shipos_sso_headers() {
    nocache_headers();
    header('Cache-Control: private, no-store, max-age=0');
    header('Referrer-Policy: no-referrer');
    header('Vary: Cookie', false);
}

function shipos_sso_base64url($value) {
    return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
}

function shipos_sso_role($user) {
    return $user->user_login === 'echoboard' && in_array('administrator', (array)$user->roles, true) ? 'admin' : 'viewer';
}

function shipos_sso_home() {
    shipos_sso_headers();
    $state = isset($_GET['state']) && is_string($_GET['state']) ? sanitize_text_field(wp_unslash($_GET['state'])) : '';
    if (!preg_match('/^[A-Za-z0-9_-]{20,128}$/', $state)) {
        wp_die('Start sign-in from ShipOS.', 'ShipOS', ['response'=>400]);
    }
    $return = add_query_arg(['action'=>'shipos_sso', 'state'=>$state], admin_url('admin-post.php'));
    wp_safe_redirect(wp_login_url($return));
    exit;
}

function shipos_sso_issue() {
    shipos_sso_headers();
    if (!is_user_logged_in()) {
        shipos_sso_home();
    }
    $secret = defined('SHIPOS_SSO_SECRET') ? SHIPOS_SSO_SECRET : '';
    $callback = defined('SHIPOS_SSO_CALLBACK') ? SHIPOS_SSO_CALLBACK : 'https://shipos.echoboardhq.com/auth/callback';
    $state = isset($_GET['state']) && is_string($_GET['state']) ? sanitize_text_field(wp_unslash($_GET['state'])) : '';
    if (strlen($secret) < 32 || !preg_match('/^[A-Za-z0-9_-]{20,128}$/', $state) || wp_http_validate_url($callback) === false) {
        status_header(503);
        wp_die(esc_html__('ShipOS sign-in is not configured.', 'shipos-sso'));
    }
    $user = wp_get_current_user();
    if (!user_can($user, 'read') || '1' === (string)get_user_meta($user->ID, '_echoboard_require_password_change', true) || !wp_get_session_token()) {
        wp_die('Complete your WordPress sign-in and password change first.', 'ShipOS', ['response'=>403]);
    }
    $now = time();
    $payload = array(
        'sub' => (string) $user->ID,
        'sid' => hash('sha256', wp_get_session_token()),
        'credential' => hash_hmac('sha256', $user->user_pass, $secret),
        'iss' => home_url('/'),
        'aud' => 'shipos',
        'name' => (string) $user->display_name,
        'login' => (string) $user->user_login,
        'role' => shipos_sso_role($user),
        'iat' => $now,
        'exp' => $now + 60,
        'jti' => shipos_sso_base64url(random_bytes(24)),
        'state' => $state,
    );
    $encoded = shipos_sso_base64url(wp_json_encode($payload));
    $signature = shipos_sso_base64url(hash_hmac('sha256', $encoded, $secret, true));
    $destination = add_query_arg('assertion', $encoded . '.' . $signature, $callback);
    wp_redirect(esc_url_raw($destination), 302, 'ShipOS');
    exit;
}

// Signed server-to-server check. Never accepts or transmits a WordPress password
// or raw WP cookie. A verifier hash alone cannot authenticate to WordPress.
function shipos_sso_verify() {
    shipos_sso_headers();
    $secret = defined('SHIPOS_SSO_SECRET') ? SHIPOS_SSO_SECRET : '';
    $raw = file_get_contents('php://input', false, null, 0, 2049);
    $signature = $_SERVER['HTTP_X_SHIPOS_SIGNATURE'] ?? '';
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || strlen($secret) < 32 || strlen($raw) > 2048 || !is_string($signature) || !hash_equals(hash_hmac('sha256', $raw, $secret), $signature)) {
        wp_send_json(['valid'=>false], 403);
    }
    $body = json_decode($raw, true);
    if (!is_array($body) || !is_int($body['ts'] ?? null) || abs(time()-$body['ts']) > 30 || !is_string($body['sid'] ?? null) || !preg_match('/^[a-f0-9]{64}$/', $body['sid']) || !is_string($body['sub'] ?? null) || !ctype_digit($body['sub'])) {
        wp_send_json(['valid'=>false], 400);
    }
    $user = get_user_by('id', (int)$body['sub']);
    $sessions = $user ? get_user_meta($user->ID, 'session_tokens', true) : [];
    $session = is_array($sessions) ? ($sessions[$body['sid']] ?? null) : null;
    if (!$user || !is_string($body['credential'] ?? null) || !hash_equals(hash_hmac('sha256', $user->user_pass, $secret), $body['credential']) || !user_can($user, 'read') || !is_array($session) || ($session['expiration'] ?? 0) <= time() || '1' === (string)get_user_meta($user->ID, '_echoboard_require_password_change', true)) {
        wp_send_json(['valid'=>false]);
    }
    wp_send_json(['valid'=>true, 'sub'=>(string)$user->ID, 'name'=>(string)$user->display_name,
        'login'=>(string)$user->user_login, 'role'=>shipos_sso_role($user)]);
}

add_action('admin_post_shipos_sso', 'shipos_sso_issue');
add_action('admin_post_nopriv_shipos_sso', 'shipos_sso_home');
add_action('admin_post_shipos_sso_verify', 'shipos_sso_verify');
add_action('admin_post_nopriv_shipos_sso_verify', 'shipos_sso_verify');
