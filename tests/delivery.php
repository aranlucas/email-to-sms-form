<?php

declare(strict_types=1);

require_once __DIR__ . '/../src/ReminderForm.php';

$assertions = 0;
function check(bool $condition, string $message): void
{
    global $assertions;
    ++$assertions;
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

final class FakeTransport implements ReminderTransport
{
    public array $calls = [];
    public function __construct(private array $results) {}
    public function send(string $recipient, string $message): bool
    {
        $this->calls[] = [$recipient, $message];
        $result = array_shift($this->results);
        if ($result instanceof Throwable) {
            throw $result;
        }
        return $result;
    }
}

foreach ([
    [[true, true, true, true, true], 'accepted', 200],
    [[true, true, true, true, false], 'partial', 502],
    [[false, false, true, false, false], 'partial', 502],
    [[false, false, false, false, false], 'failed', 502],
] as [$results, $status, $httpStatus]) {
    $transport = new FakeTransport($results);
    ob_start();
    $report = ReminderDelivery::send('2025550100', "Literal <b>message</b>\nSecond line", fn () => $transport);
    check(ob_get_clean() === '', 'Delivery must not print request or SMTP diagnostics.');
    check($report['status'] === $status, 'Must aggregate every outcome, not only the final send.');
    check($report['http_status'] === $httpStatus, 'HTTP status must reflect aggregate outcome.');
    check(count($report['outcomes']) === 5 && count($transport->calls) === 5, 'Every gateway is attempted once, including after a rejection.');
    check(count(array_unique(array_column($transport->calls, 0))) === 5, 'Gateway recipients must be distinct.');
    foreach ($transport->calls as $index => [$recipient]) {
        check(($report['outcomes'][$recipient] ?? null) === $results[$index], 'Each recipient must retain its own transport result.');
    }
    check(array_unique(array_column($transport->calls, 1)) === ["Literal <b>message</b>\nSecond line"], 'Pass the literal message to every gateway.');
    check(!str_contains($report['message'], '2025550100'), 'Public result must not leak the phone number.');
    if ($status === 'partial') {
        check(str_contains($report['message'], 'duplicate'), 'Partial acceptance must warn against blind retries.');
    }
}

foreach (['1-202-555-0100', '+1 (202) 555-0100', ' (202) 555-0100 ', '202.555.0100'] as $phone) {
    $transport = new FakeTransport(array_fill(0, 5, true));
    $report = ReminderDelivery::send($phone, 'Hello', fn () => $transport);
    check($report['status'] === 'accepted', 'Accept common North American phone formatting.');
    check(str_starts_with($transport->calls[0][0], '2025550100@'), 'Use the normalized phone number in the gateway address.');
}

foreach ([null, [], 2025550100, '', '202555010', '202555010000', "2025550100\r\nBcc: x@example.test", '+44 2025550100', '2025550100@other.test', '2025550100,3035550100'] as $phone) {
    $factoryCalls = 0;
    $report = ReminderDelivery::send($phone, 'Hello', function () use (&$factoryCalls) { ++$factoryCalls; throw new RuntimeException('must not run'); });
    check($report['status'] === 'invalid' && $report['http_status'] === 422, 'Reject malformed phone values.');
    check($factoryCalls === 0 && $report['outcomes'] === [], 'Invalid phone must not initialize transport or attempt delivery.');
}
foreach ([null, [], 123, " \t\r\n"] as $message) {
    $factoryCalls = 0;
    $report = ReminderDelivery::send('2025550100', $message, function () use (&$factoryCalls) { ++$factoryCalls; throw new RuntimeException('must not run'); });
    check($report['status'] === 'invalid', 'Reject missing, malformed or blank messages.');
    check($factoryCalls === 0 && $report['outcomes'] === [], 'Invalid message must not initialize transport.');
}
// A lost DATA acknowledgement can throw after the gateway has accepted mail.
$transport = new FakeTransport([new RuntimeException('lost acknowledgement'), false, false, false, false]);
ob_start();
$report = ReminderDelivery::send('2025550100', 'Hello', fn () => $transport);
check(ob_get_clean() === '' && !str_contains($report['message'], 'lost acknowledgement'), 'SMTP exception diagnostics must remain private.');
check($report['status'] === 'failed' && $report['http_status'] === 502 && count($transport->calls) === 5, 'Unconfirmed acceptance remains a failed request and attempts later gateways.');
check(str_contains($report['message'], 'confirmed acceptance') && str_contains($report['message'], 'duplicate'), 'Unconfirmed SMTP failure must describe uncertainty and duplicate retry risk.');

$report = ReminderDelivery::send('2025550100', 'Hello', function () { throw new RuntimeException('private configuration error'); });
check($report['status'] === 'unavailable' && $report['http_status'] === 503 && $report['outcomes'] === [], 'Configuration failure must not claim delivery attempts.');
check(!str_contains($report['message'], 'private configuration error'), 'Configuration diagnostics must remain private.');
// The gateway records acceptance before the caller loses its acknowledgement.
$gateway = new class implements ReminderTransport {
    public int $accepted = 0;

    public function send(string $recipient, string $message): bool
    {
        if (str_ends_with($recipient, '@vtext.com')) {
            ++$this->accepted;
            throw new RuntimeException('timeout after acceptance');
        }
        return false;
    }
};
$post = ['submission' => ReminderForm::issueToken(), 'email' => '2025550100', 'message' => 'fixture'];
$otherTab = ReminderForm::issueToken();
$first = ReminderForm::submit($post, function () use ($post, $gateway) {
    $overlap = ReminderForm::submit($post, fn () => $gateway);
    check($overlap['http_status'] === 409, 'A replay must be blocked even before the first send finishes.');
    return $gateway;
});
check($first['http_status'] === 502 && $gateway->accepted === 1, 'A timeout can hide actual gateway acceptance.');
$retry = ReminderForm::submit($post, fn () => $gateway);
check($retry['http_status'] === 409 && $gateway->accepted === 1, 'Replaying the same form after a timeout must not send twice.');
$post['submission'] = $otherTab;
ReminderForm::submit($post, fn () => $gateway);
check($gateway->accepted === 2, 'A separate form can intentionally send identical content.');
session_start();
session_destroy();

echo "Delivery contracts passed: $assertions assertions\n";
