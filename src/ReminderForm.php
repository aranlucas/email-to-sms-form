<?php

declare(strict_types=1);

require_once __DIR__ . '/ReminderDelivery.php';

final class ReminderForm
{
    public static function issueToken(): string
    {
        if (!session_start()) {
            throw new RuntimeException('Cannot start reminder session.');
        }
        $token = bin2hex(random_bytes(32));
        // Allow multiple tabs without growing the session indefinitely.
        $_SESSION['reminder_forms'][] = $token;
        $_SESSION['reminder_forms'] = array_slice($_SESSION['reminder_forms'], -20);
        session_write_close();
        return $token;
    }

    /** @param callable(): ReminderTransport $makeTransport */
    public static function submit(array $post, callable $makeTransport): array
    {
        $token = $post['submission'] ?? null;
        if (is_string($token) && session_start()) {
            // Consume under the session lock and release it before any SMTP work.
            $key = array_search($token, $_SESSION['reminder_forms'] ?? [], true);
            if ($key !== false) {
                unset($_SESSION['reminder_forms'][$key]);
            }
            if (session_write_close() && $key !== false) {
                return ReminderDelivery::send($post['email'] ?? null, $post['message'] ?? null, $makeTransport);
            }
        }

        return [
            'status' => 'expired',
            'http_status' => 409,
            'message' => 'This form has expired or was already submitted. No message was sent by this request. Check with the recipient before sending again.',
        ];
    }
}
