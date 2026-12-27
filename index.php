<?php

declare(strict_types=1);

if (getenv('REMINDER_AUTHORIZED') !== '1') {
    http_response_code(403);
    exit('Sign in through the application.');
}

require_once __DIR__ . '/src/ReminderForm.php';

$submission = ReminderForm::issueToken();
header('Cache-Control: no-store');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Write and send a text message through your configured messaging gateway.">
  <link rel="icon" type="image/svg+xml" href="assets/icon.svg">
  <link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
  <title>Send a text message · Email to SMS</title>
  <link href="css/bootstrap.min.css" rel="stylesheet">
  <link href="css/reminder.css" rel="stylesheet">
</head>
<body>
  <a class="skip-link" href="#message-form">Skip to message</a>
  <header class="app-header">
    <div class="page-width"><a class="app-name" href="./"><img src="assets/icon.svg" alt="" width="32" height="32">Email to SMS</a></div>
  </header>
  <main class="page-width">
    <div class="message-layout">
      <section class="introduction" aria-labelledby="page-title">
        <h1 id="page-title">Send a text message</h1>
        <p>Send a reminder to a North American phone number through the configured messaging gateways.</p>
        <form action="/logout" method="post"><button type="submit">Sign out</button></form>
      </section>
      <form id="message-form" action="smtpgmail.php" method="post" aria-labelledby="page-title">
        <input type="hidden" name="submission" value="<?= $submission ?>">
        <div class="field">
          <label for="recipient">Phone number <span class="required-label">(required)</span></label>
          <input id="recipient" class="form-control" type="tel" inputmode="tel" autocomplete="tel" name="email" required aria-describedby="recipient-help">
          <p class="field-help" id="recipient-help">Use a 10-digit North American number, optionally with +1.</p>
        </div>
        <div class="field">
          <label for="message">Message <span class="required-label">(required)</span></label>
          <textarea id="message" class="form-control" name="message" rows="6" required aria-describedby="message-help"></textarea>
          <p class="field-help" id="message-help">Review your message before sending.</p>
        </div>
        <button class="btn btn-primary send-button" type="submit">Send message</button>
      </form>
      <aside class="gateway-note" aria-labelledby="delivery-heading">
        <h2 id="delivery-heading">Delivery receipts</h2>
        <p>After sending, you’ll see whether the gateways accepted your message. Check with the recipient to confirm delivery to their phone.</p>
      </aside>
    </div>
  </main>
</body>
</html>
