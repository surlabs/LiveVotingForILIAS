<?php
declare(strict_types=1);

/**
 * This file is part of the LiveVoting Repository Object plugin for ILIAS.
 * This plugin allows to create real time votings within ILIAS.
 *
 * The LiveVoting Repository Object plugin for ILIAS is open-source and licensed under GPL-3.0.
 * For license details, visit https://www.gnu.org/licenses/gpl-3.0.en.html.
 *
 * To report bugs or participate in discussions, visit the Mantis system and filter by
 * the category "LiveVoting" at https://mantis.ilias.de.
 *
 * More information and source code are available at:
 * https://github.com/surlabs/LiveVoting
 *
 * If you need support, please contact the maintainer of this software at:
 * info@surlabs.es
 *
 */

use LiveVoting\platform\ilias\LiveVotingContext;
use LiveVoting\platform\LiveVotingConfig;
use LiveVoting\player\LiveVotingInitialisationUI;
use LiveVoting\Utils\ParamManager;
use LiveVoting\votings\LiveVoting;
use LiveVoting\votings\LiveVotingParticipant;

require_once __DIR__ . '/../../../../../../../libs/composer/vendor/autoload.php';
require_once "dir.php";


try {
    LiveVotingInitialisationUI::init();

    LiveVotingParticipant::getInstance()->setIdentifier(session_id())->setType(2);

    LiveVotingContext::setContext(1);

    $param_manager = ParamManager::getInstance();

    $pin = $param_manager->getPin();
    if ($pin !== '' && !preg_match('/^[A-Za-z0-9]{1,32}$/', $pin)) {
        $pin = '';
    }

    global $DIC;

    $DIC->ctrl()->setTargetScript(LiveVotingConfig::getFullApiUrl());
    
    if (!empty($pin)) {
        $live_voting = LiveVoting::getLiveVotingFromPin($pin);
        if ($live_voting && $live_voting->isAnonymous()) {
            $DIC->ctrl()->redirectByClass(["ilUIPluginRouterGUI", "LiveVotingPlayerGUI"], 'startVoterPlayer');
        } else if ($live_voting) {
            $base_url = parse_url(ILIAS_HTTP_PATH, PHP_URL_SCHEME) . "://" . parse_url(ILIAS_HTTP_PATH, PHP_URL_HOST);

            $obj_id = LiveVoting::getObjIdFromPin($pin, false);
            $refs = ilObject::_getAllReferences($obj_id);

            if (empty($refs)) {
                throw new Exception("No references found for pin: {$pin}");
            }

            $ref_id = key($refs);
            $non_anonymous_voting_link = "{$base_url}/goto.php?target=xlvo_1_pin_" . $pin;

            $DIC->ctrl()->redirectToURL($non_anonymous_voting_link);
        } else {
            $DIC->ctrl()->redirectByClass(["ilUIPluginRouterGUI", "LiveVotingPlayerGUI"], 'requestPin');
        }
    } else {
        $DIC->ctrl()->redirectByClass(["ilUIPluginRouterGUI", "LiveVotingPlayerGUI"], 'requestPin');
    }
} catch (Throwable $ex) {
    if (isset($DIC) && $DIC->offsetExists('ilLoggerFactory')) {
        $DIC->logger()->root()->error('LiveVoting pin.php: ' . $ex->getMessage());
    }
    http_response_code(400);
    header('Content-Type: text/html; charset=utf-8');
    echo htmlspecialchars('An error occurred, please check the PIN and try again.', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')
        . "<br /><br /><a href='/'>back</a>";
}
