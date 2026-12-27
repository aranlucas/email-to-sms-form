<?php

declare(strict_types=1);

function pageHeader(string $title, bool $form = false): void
{
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
<?php if ($form): ?>
  <meta name="description" content="Write and send a text message through your configured messaging gateway.">
<?php endif; ?>
  <link rel="icon" type="image/svg+xml" href="assets/icon.svg">
  <link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
  <title><?= htmlspecialchars($title, ENT_QUOTES, 'UTF-8') ?> · Email to SMS</title>
  <link href="css/bootstrap.min.css" rel="stylesheet">
  <link href="css/reminder.css" rel="stylesheet">
</head>
<body>
<?php if ($form): ?>
  <a class="skip-link" href="#message-form">Skip to message</a>
<?php endif; ?>
  <header class="app-header">
    <div class="page-width"><a class="app-name" href="./"><img src="assets/icon.svg" alt="" width="32" height="32">Email to SMS</a></div>
  </header>
<?php
}
