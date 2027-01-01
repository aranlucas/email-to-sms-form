<?php

declare(strict_types=1);

interface ReminderTransport
{
    /** True means the gateway accepted the message, not that the phone received it. */
    public function send(string $recipient, string $message): bool;
}

final class ReminderDelivery
{
    // Area codes and exchanges never start with 0 or 1, so a country code with a digit
    // missing is not a 10-digit number.
    // Shared with HTML pattern. Escape hyphens for the browser's Unicode sets mode.
    public const PHONE_PATTERN = '(?:\+?1[ .\-]?)?(?:\([2-9][0-9]{2}\)|[2-9][0-9]{2})[ .\-]?[2-9][0-9]{2}[ .\-]?[0-9]{4}';

    // Preserve the application's existing gateway list; availability is provider-dependent.
    private const GATEWAYS = [
        'messaging.sprintpcs.com',
        'vtext.com',
        'tmomail.net',
        'txt.att.net',
        'mymetropcs.com',
    ];

    /**
     * @param callable(): ReminderTransport $makeTransport
     * @return array{status: string, http_status: int, message: string}
     */
    public static function send(mixed $phone, mixed $message, callable $makeTransport): array
    {
        if (!is_string($phone) || !preg_match(
            '/\A' . self::PHONE_PATTERN . '\z/',
            trim($phone)
        )) {
            return self::report('invalid', 422, 'Enter a 10-digit phone number, optionally with the +1 country code.');
        }
        if (!is_string($message) || trim($message) === '') {
            return self::report('invalid', 422, 'Enter a message before sending.');
        }

        $number = preg_replace('/[^0-9]/', '', $phone);
        if (strlen($number) === 11) {
            $number = substr($number, 1);
        }

        try {
            $transport = $makeTransport();
        } catch (Throwable) {
            return self::report('unavailable', 503, 'Messaging is unavailable. Check the server mail configuration.');
        }

        $accepted = 0;
        foreach (self::GATEWAYS as $gateway) {
            try {
                $confirmed = $transport->send($number . '@' . $gateway, $message);
            } catch (Throwable) {
                // A lost acknowledgement is unconfirmed. Still try the other gateways.
                continue;
            }
            if ($confirmed) {
                ++$accepted;
            }
        }

        if ($accepted === count(self::GATEWAYS)) {
            return self::report('accepted', 200, 'All configured gateways accepted the message. Phone delivery is not confirmed.');
        }
        if ($accepted > 0) {
            return self::report('partial', 502, 'Some gateways accepted the message, but others failed. Phone delivery is not confirmed. Retrying may send duplicate messages.');
        }
        return self::report('failed', 502, 'No gateway confirmed acceptance of the message. Phone delivery is not confirmed. Retrying may send duplicate messages.');
    }

    private static function report(string $status, int $httpStatus, string $message): array
    {
        return ['status' => $status, 'http_status' => $httpStatus, 'message' => $message];
    }
}
