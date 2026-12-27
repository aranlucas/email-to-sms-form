<?php

declare(strict_types=1);

if (getenv('REMINDER_AUTHORIZED') !== '1') {
    http_response_code(403);
    exit('Sign in through the application.');
}

require_once __DIR__ . '/src/PhpMailerTransport.php';
require_once __DIR__ . '/src/ReminderForm.php';

$report = ReminderForm::submit($_POST, [PhpMailerTransport::class, 'fromEnvironment']);

$heading = match ($report['status']) {
    'accepted' => 'Gateways accepted your message',
    'partial' => 'Some gateways accepted your message',
    'failed' => 'Gateway acceptance unconfirmed',
    'expired' => 'Form no longer active',
    'invalid' => 'Check your message',
    'unavailable' => 'Messaging unavailable',
};

http_response_code($report['http_status']);
header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-store');
require_once __DIR__ . '/src/PageHeader.php';
pageHeader($heading);
?>
  <main class="page-width result-layout">
    <h1><?= $heading ?></h1>
    <p><?= htmlspecialchars($report['message'], ENT_QUOTES, 'UTF-8') ?></p>
    <p><a class="result-return" href="index.php">Back to the message form</a></p>
  </main>
</body>
</html>
