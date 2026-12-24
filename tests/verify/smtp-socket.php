<?php

declare(strict_types=1);

namespace PHPMailer\PHPMailer;

// Used by the verify skill. PHP finds this before the built-in function, so PHPMailer's
// own SMTP client talks to the loopback mail server in stand-ins.ts instead of Gmail.
function stream_socket_client(string $to, &$code, &$error, $timeout, $flags, $context)
{
    return \stream_socket_client('tcp://127.0.0.1:4525', $code, $error, $timeout);
}
