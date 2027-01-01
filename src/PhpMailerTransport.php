<?php

declare(strict_types=1);

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\SMTP;

require_once __DIR__ . '/ReminderDelivery.php';

final class PhpMailerTransport implements ReminderTransport
{
    private function __construct(private readonly PHPMailer $mailer)
    {
    }

    public static function fromEnvironment(?SMTP $smtp = null): self
    {
        $username = getenv('REMINDER_SMTP_USERNAME');
        $password = getenv('REMINDER_SMTP_PASSWORD');
        $from = getenv('REMINDER_FROM_ADDRESS');
        $autoload = __DIR__ . '/../vendor/autoload.php';
        if ($username === false || $username === '' || $password === false || $password === ''
            || $from === false || !filter_var($from, FILTER_VALIDATE_EMAIL)
            || !is_file($autoload)) {
            throw new RuntimeException('SMTP configuration or dependencies are unavailable.');
        }

        require_once $autoload;
        require_once __DIR__ . '/GatewaySmtp.php';
        $mail = new PHPMailer(true);
        $mail->isSMTP();
        $mail->setSMTPInstance($smtp ?? new GatewaySmtp());
        $mail->SMTPKeepAlive = true;
        $mail->CharSet = PHPMailer::CHARSET_UTF8;
        $mail->SMTPAuth = true;
        $mail->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
        $mail->Host = 'smtp.gmail.com';
        $mail->Port = 465;
        $mail->Timeout = 10;
        $mail->Username = $username;
        $mail->Password = $password;
        $mail->setFrom($from, 'Email to SMS');
        return new self($mail);
    }

    public function send(string $recipient, string $message): bool
    {
        $this->mailer->clearAllRecipients();
        $this->mailer->addAddress($recipient);
        $this->mailer->Body = $message;
        // PHPMailer treats the non-empty text "0" as empty.
        $this->mailer->AllowEmpty = $message === '0';

        return $this->mailer->send();
    }
}
