<?php

declare(strict_types=1);

use PHPMailer\PHPMailer\SMTP;

/** Keeps a silent mail server from using up the whole request or confusing later sends. */
class GatewaySmtp extends SMTP
{
    // Seconds to wait for a reply; PHPMailer doubles it after the message body and
    // defaults to 300. Five stalled gateways must fit in the 120 seconds php.ts allows.
    public $Timelimit = 10;

    protected function get_lines()
    {
        $reply = parent::get_lines();
        if ($reply === '') {
            // A late reply would be read as the answer to the next gateway's command.
            $this->close();
        }
        return $reply;
    }
}
