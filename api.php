<?php
/**
 * Kana Keiko — Optional PHP state sync endpoint (Synology Web Station / Apache / Nginx)
 * Copyright (C) 2026 Francisco de los Ríos
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 *
 * Stores learning progress in ./data/kana_progress.json with exclusive locking.
 * Compatible with PHP 7.4+ and PHP 8.x.
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('X-KanaKeiko-Sync: php');

$dataDir = __DIR__ . DIRECTORY_SEPARATOR . 'data';
if (!is_dir($dataDir)) {
    @mkdir($dataDir, 0775, true);
}

// Always keep progress inside ./data/ so data/.htaccess protects it from direct HTTP access
$stateFile = $dataDir . DIRECTORY_SEPARATOR . 'kana_progress.json';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($method === 'GET') {
    if (!is_file($stateFile)) {
        echo '{}';
        exit;
    }
    $fp = @fopen($stateFile, 'rb');
    if ($fp === false) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'Cannot read state file']);
        exit;
    }
    flock($fp, LOCK_SH);
    $content = stream_get_contents($fp);
    flock($fp, LOCK_UN);
    fclose($fp);

    if ($content === false || trim($content) === '') {
        echo '{}';
        exit;
    }
    echo $content;
    exit;
}

if ($method === 'POST') {
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Empty payload']);
        exit;
    }
    if (strlen($raw) > 1048576) { // 1 MB safety limit
        http_response_code(413);
        echo json_encode(['ok' => false, 'error' => 'Payload too large']);
        exit;
    }

    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Invalid JSON']);
        exit;
    }

    $targetDir = dirname($stateFile);
    if (!is_dir($targetDir) || !is_writable($targetDir)) {
        http_response_code(500);
        echo json_encode([
            'ok' => false,
            'error' => 'The data/ directory is not writable by the web server user.'
        ]);
        exit;
    }

    $forceWrite = !empty($decoded['force']);
    unset($decoded['force']);

    // Preserve server timestamp if client didn't send one
    if (!isset($decoded['updatedAt']) || !is_numeric($decoded['updatedAt'])) {
        $decoded['updatedAt'] = (int) round(microtime(true) * 1000);
    }

    $lockFile = $stateFile . '.lock';
    $lockFp = @fopen($lockFile, 'cb');
    if ($lockFp !== false) {
        flock($lockFp, LOCK_EX);
    }

    // Prevent stale tabs from overwriting newer cross-device progress unless explicitly forced (import/reset)
    if (!$forceWrite && is_file($stateFile)) {
        $existingRaw = @file_get_contents($stateFile);
        if ($existingRaw !== false && trim($existingRaw) !== '') {
            $existing = json_decode($existingRaw, true);
            if (is_array($existing) && isset($existing['updatedAt']) && is_numeric($existing['updatedAt'])) {
                if ((float) $existing['updatedAt'] > (float) $decoded['updatedAt']) {
                    if ($lockFp !== false) {
                        flock($lockFp, LOCK_UN);
                        fclose($lockFp);
                    }
                    echo json_encode(['ok' => true, 'stale' => true, 'updatedAt' => $existing['updatedAt']]);
                    exit;
                }
            }
        }
    }

    $encoded = json_encode($decoded, JSON_UNESCAPED_UNICODE);
    if ($encoded === false) {
        if ($lockFp !== false) {
            flock($lockFp, LOCK_UN);
            fclose($lockFp);
        }
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'JSON encode failed']);
        exit;
    }

    $tmpFile = $stateFile . '.tmp.' . getmypid();
    $written = @file_put_contents($tmpFile, $encoded, LOCK_EX);
    $ok = ($written !== false) && @rename($tmpFile, $stateFile);
    if (!$ok) {
        @unlink($tmpFile);
        // Fallback direct write
        $ok = (@file_put_contents($stateFile, $encoded, LOCK_EX) !== false);
    }

    if ($lockFp !== false) {
        flock($lockFp, LOCK_UN);
        fclose($lockFp);
    }

    if (!$ok) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'Failed to persist state file']);
        exit;
    }

    echo json_encode(['ok' => true, 'updatedAt' => $decoded['updatedAt']]);
    exit;
}

http_response_code(405);
echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
