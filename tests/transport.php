<?php

declare(strict_types=1);

require_once __DIR__ . '/../vendor/autoload.php';
require_once __DIR__ . '/../src/PhpMailerTransport.php';

use PHPMailer\PHPMailer\SMTP;
use PHPMailer\PHPMailer\Exception as MailerException;

// The real PHPMailer builds messages and drives its SMTP protocol. This fake SMTP
// adapter records every operation without creating a socket or using credentials.
final class FakeSmtp extends SMTP
{
    public array $deliveries = [];
    public array $recipients = [];
    public array $results = [false, true];
    public int $connections = 0;
    public bool $authenticated = false;
    private bool $open = false;
    public function connect($host, $port = null, $timeout = 30, $options = [])
    {
        ++$this->connections;
        return $this->open = true;
    }
    public function connected() { return $this->open; }
    public function hello($host = '') { return true; }
    public function authenticate($username, $password, $authtype = null, $OAuth = null)
    {
        return $this->authenticated = $username === 'sender@example.test' && $password === 'fixture';
    }
    public function reset() { return true; }
    public function mail($from, $ret = '', $envid = '') { $this->recipients = []; return true; }
    public function recipient($address, $dsn = '')
    {
        $this->recipients[] = $address;
        return true;
    }
    public function data($message)
    {
        $this->deliveries[] = ['recipients' => $this->recipients, 'message' => $message];
        return array_shift($this->results) ?? true;
    }
    public function quit($close_on_error = true) { $this->close(); return true; }
    public function close() { $this->recipients = []; $this->open = false; }
}

$assertions = 0;
function check(bool $condition, string $message): void
{
    global $assertions;
    ++$assertions;
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

putenv('REMINDER_SMTP_USERNAME=sender@example.test');
putenv('REMINDER_SMTP_PASSWORD=fixture');
putenv('REMINDER_FROM_ADDRESS=sender@example.test');
$smtp = new FakeSmtp();
$transport = PhpMailerTransport::fromEnvironment($smtp);

ob_start();
try {
    $transport->send('2025550100@vtext.com', '<img src="fixture.txt">Hello');
    throw new RuntimeException('Expected fake SMTP rejection.');
} catch (MailerException $error) {
}
check(stripos($smtp->deliveries[0]['message'], 'Content-Type: text/plain; charset=UTF-8') !== false, 'SMTP message declares plain UTF-8 text.');
check($smtp->authenticated, 'SMTP uses the configured credentials.');
check($smtp->deliveries[0]['recipients'] === ['2025550100@vtext.com'], 'Only the requested gateway receives the first message.');
check(str_contains($smtp->deliveries[0]['message'], '<img src="fixture.txt">Hello'), 'User markup is preserved as literal text.');

check($transport->send('2025550100@txt.att.net', 'Second message'), 'A later gateway can succeed after the first failed.');
check($smtp->deliveries[1]['recipients'] === ['2025550100@txt.att.net'], 'Only the current recipient reaches SMTP.');
check(!str_contains($smtp->deliveries[1]['message'], 'fixture.txt') && str_contains($smtp->deliveries[1]['message'], 'Second message'), 'Each send gets only its own message body.');
check(ob_get_clean() === '', 'Transport must not emit SMTP or recipient diagnostics.');

$pipelineSmtp = new FakeSmtp();
$pipelineSmtp->results = [false, true, true, true, true];
$report = ReminderDelivery::send('2025550100', '0', fn () => PhpMailerTransport::fromEnvironment($pipelineSmtp));
check($report['status'] === 'partial', 'Whole delivery command preserves the first failure through the real mailer.');
check(count($pipelineSmtp->deliveries) === 5, 'A non-empty zero message reaches every fake gateway.');
check($pipelineSmtp->connections === 1, 'Every gateway shares one SMTP connection, even after a rejection.');

// A mail server that stops answering after the first message body. Replies are queued
// up front on a socket pair, so PHPMailer's own SMTP client runs without a network.
final class StallingSmtp extends GatewaySmtp
{
    public array $peers = [];
    protected function getSMTPConnection($host, $port = null, $timeout = 30, $options = [])
    {
        [$client, $peer] = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, 0);
        $login = "220 stub\r\n250-stub\r\n250 AUTH PLAIN\r\n334 \r\n235 ok\r\n";
        $message = "250 ok\r\n250 ok\r\n354 go\r\n";
        fwrite($peer, $login . $message . ($this->peers ? "250 ok\r\n250 ok\r\n" : ''));
        $this->peers[] = $peer;
        return $client;
    }
}

$stalling = new StallingSmtp();
check($stalling->Timelimit * 2 * 5 < 120, 'Five stalled gateways must finish before the CGI time limit.');
$stalling->Timelimit = 1;
$transport = PhpMailerTransport::fromEnvironment($stalling);
try {
    $transport->send('2025550100@vtext.com', 'Hello');
    throw new RuntimeException('Expected an unconfirmed send.');
} catch (MailerException $error) {
}
check($transport->send('2025550100@txt.att.net', 'Hello'), 'A stalled gateway must not stop the next one.');
check(count($stalling->peers) === 2, 'The next gateway must not read a late reply from the stalled connection.');
echo "PHPMailer adapter contracts passed: $assertions assertions\n";
