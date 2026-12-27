<?php

declare(strict_types=1);

if (getenv('REMINDER_AUTHORIZED') !== '1') {
    http_response_code(403);
    exit('Sign in through the application.');
}

require_once __DIR__ . '/src/PhpMailerTransport.php';
require_once __DIR__ . '/src/ReminderForm.php';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    $report = ['http_status' => 405, 'message' => 'Submit the message form to send a reminder.'];
} else {
    $report = ReminderForm::submit(
        $_POST,
        [PhpMailerTransport::class, 'fromEnvironment']
    );
}

$heading = match ($report['status'] ?? null) {
    'accepted' => 'Gateways accepted your message',
    'partial' => 'Some gateways accepted your message',
    'failed' => 'Gateway acceptance unconfirmed',
    'expired' => 'Form no longer active',
    'invalid' => 'Check your message',
    'unavailable' => 'Messaging unavailable',
    default => 'Open the message form',
};

http_response_code($report['http_status']);
header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-store');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" type="image/svg+xml" href="assets/icon.svg">
  <link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
  <title><?= $heading ?> · Email to SMS</title>
  <link href="css/bootstrap.min.css" rel="stylesheet">
  <link href="css/reminder.css" rel="stylesheet">
</head>
<body>
  <header class="app-header">
    <div class="page-width"><a class="app-name" href="./"><img src="assets/icon.svg" alt="" width="32" height="32">Email to SMS</a></div>
  </header>
  <main class="page-width result-layout">
    <h1><?= $heading ?></h1>
    <p><?= htmlspecialchars($report['message'], ENT_QUOTES, 'UTF-8') ?></p>
    <p><a class="result-return" href="index.php">Back to the message form</a></p>
  </main>
</body>
</html>
