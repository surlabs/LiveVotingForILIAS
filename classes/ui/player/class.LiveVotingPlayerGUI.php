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
use LiveVoting\platform\LiveVotingException;
use LiveVoting\UI\LiveVotingDisplayPlayerUI;
use LiveVoting\Utils\LiveVotingJs;
use LiveVoting\Utils\LiveVotingUtils;
use LiveVoting\Utils\ParamManager;
use LiveVoting\votings\LiveVoting;
use LiveVoting\votings\LiveVotingPlayer;
use LiveVoting\votings\LiveVotingVoter;
use LiveVoting\objects\modes\LiveVotingMode;
use LiveVoting\votings\LiveVotingParticipant;

/**
 * Class LiveVotingPlayerGUI
 * @authors Jesús Copado, Daniel Cazalla, Saúl Díaz, Juan Aguilar <info@surlabs.es>
 *
 * @ilCtrl_isCalledBy LiveVotingPlayerGUI: ilObjPluginDispatchGUI, ilUIPluginRouterGUI, LiveVotingFreeTextPlayerGUI, LiveVotingCorrectOrderPlayerGUI, LiveVotingSingleVotePlayerGUI, LiveVotingPrioritiesPlayerGUI
 */
class LiveVotingPlayerGUI
{
    /**
     * The voter player runs its own session handler, so these messages travel in the request, not in the session.
     */
    private const NICKNAME_REMOVED_PARAM = 'xlvo_nickname_removed';

    /**
     * Language key of the message for the PIN just entered, if it cannot be used.
     */
    private string $pin_error = '';

    /**
     * @var ilLiveVotingPlugin
     */
    private ilLiveVotingPlugin $plugin_object;

    /**
     * @var LiveVoting Object
     */
    private LiveVoting $live_voting;

    /**
     * @var ilTemplate Template for the framework surrounding the voting
     */
    private ilTemplate $voter_template;

    /**
     * @var ilTemplate Template for the voting itself
     */
    private ilTemplate $voting_template;

    /**
     * @throws LiveVotingException
     * @throws ilCtrlException
     */
    public function executeCommand(): void
    {
        global $DIC, $tpl;

        $this->setPluginObject(ilLiveVotingPlugin::getInstance());
        $param_manager = ParamManager::getInstance();

        $pin = $param_manager->getPin();

        if (empty($pin)) {
            $this->requestPin();
            return;
        }

        $live_voting = LiveVoting::getLiveVotingFromPin((string) $pin);
        $pin_error = $this->getPinErrorKey($live_voting);

        if ($pin_error !== '') {
            $param_manager->setPin('');
            $this->pin_error = $pin_error;
            $this->requestPin();
            return;
        }

        $this->setLiveVoting($live_voting);

        $next_class = $DIC->ctrl()->getNextClass();

        switch ($next_class) {
            case '':
                $is_voting_anonymous = $this->getLiveVoting()->isAnonymous();
                $is_valid_user = !(is_null($DIC->user()) || $DIC->user()->getId() == 0 || $DIC->user()->getId() == 13);

                if (!$is_voting_anonymous && !$is_valid_user) {
                    $login_target = LiveVotingConfig::getBaseVoteUrl() . "goto.php?target=xlvo_1_pin_" . $pin;


                    $DIC->ctrl()->redirectToURL($login_target);
                } else {
                    $cmd = $DIC->ctrl()->getCmd("startVoterPlayer");
                    $this->{$cmd}();
                }

                break;
            default:
                $class_file = '../' . ltrim($DIC->ctrl()->lookupClassPath($next_class), './');
                if (is_file($class_file)) {
                    include_once($class_file);
                    $gui = new $next_class();
                    $DIC->ctrl()->forwardCommand($gui);
                } else {
                    $DIC->ui()->mainTemplate()->setOnScreenMessage('failure', 'Plugin GUI-Class not found! (' . $next_class . ')');
                }
                break;
        }
    }

    /**
     * @throws ilTemplateException
     * @throws ilSystemStyleException
     * @throws LiveVotingException
     * @throws ilCtrlException|ilException
     * @throws Exception
     */
    protected function startVoterPlayer(): void
    {
        global $DIC;

        $player = $this->live_voting->getPlayer();

        if ($this->live_voting->isAnonymous() && LiveVotingParticipant::getInstance()->getIdentifier() == ANONYMOUS_USER_ID) {
            LiveVotingContext::setContext(1);

            LiveVotingParticipant::getInstance()->setIdentifier(session_id())->setType(2);
        }

        if ($this->live_voting->getMode()->getMode() == LiveVotingMode::CHALLENGE_MODE) {
            if ($this->live_voting->isNicknames() && LiveVotingParticipant::getInstance()->getNickname($player->getId()) == "") {
                $DIC->ctrl()->redirectByClass(["ilObjPluginDispatchGUI", "LiveVotingPlayerGUI"], 'requestNickname');
            }
        }

        $this->prepareFrameworkTemplate();
        $this->prepareVotingTemplate();
        $this->initCssAndJs();
        $this->showVotingTemplate();

        if ($player->getActiveVotingObject() !== null) {
            LiveVotingQuestionTypesUI::getInstance($player)->initJS();
        }
    }

    private function prepareFrameworkTemplate(): void
    {
        global $DIC;

        // requestPin() renders this frame before any voting is known. There is no voting style to read
        // yet, so the PIN gate always uses the new look.
        $has_voting = isset($this->live_voting);
        $is_new_ui = !$has_voting
            || $this->live_voting->usesNewUI();
        $main_template = $DIC->ui()->mainTemplate();
        $main_template->setVariable('BODY_CLASS', $is_new_ui ? 'xlvo-new-ui-page' : '');
        $main_template->setVariable('NAVBAR_CLASS', $is_new_ui ? 'xlvo-new-ui-navbar' : '');
        $main_template->setVariable('PIN_LABEL', $has_voting && $is_new_ui ? 'PIN: ' . $this->live_voting->getPin() : 'PIN');

        $DIC->ui()->mainTemplate()->addCss('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/default/Voter/voter.css', '');
        $DIC->ui()->mainTemplate()->addCss('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/default/QuestionTypes/NumberRange/bootstrap-slider.min.css', '');
        $DIC->ui()->mainTemplate()->addCss('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/default/QuestionTypes/NumberRange/number_range.css', '');
        if ($is_new_ui) {
            $DIC->ui()->mainTemplate()->addCss('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/css/new_ui.css', '');
        }
    }

    /**
     * @throws ilTemplateException
     * @throws ilSystemStyleException
     * @throws ilException
     */
    private function prepareVotingTemplate(): void
    {
        global $DIC;

        $is_new_ui = $this->live_voting->usesNewUI();
        $template = $is_new_ui ? 'tpl.voter_player_new.html' : 'tpl.voter_player.html';
        $tpl_voter_player = new ilTemplate($this->getPluginObject()->getDirectory() . '/templates/default/Voter/' . $template, false, false);
        if ($is_new_ui) {
            $tpl_voter_player->setVariable('LOADING_TEXT', htmlspecialchars($this->txt('voter_loading'), ENT_QUOTES, 'UTF-8'));
        }

        $this->setVoterPlayerTemplate($tpl_voter_player);

        $DIC->ui()->mainTemplate()->addCss('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/default/default.css');

        $DIC->ui()->mainTemplate()->addJavaScript('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/js/xlvoMain.js');
        $DIC->ui()->mainTemplate()->addJavaScript('https://code.jquery.com/ui/1.14.1/jquery-ui.min.js');

        LiveVotingJs::getInstance()->name('Main')->init()->setRunCode();


    }

    /**
     * @return void
     * @throws ilCtrlException|LiveVotingException
     */
    private function initCssAndJs(): void
    {
        global $DIC;

        LiveVotingJs::getInstance()->initMathJax();

        $t = array('player_seconds', 'new_voting', 'new_voting_message', 'seconds_left', 'qtype_1_unvote', 'qtype_1_vote', 'voter_submitting', 'voter_submitted', 'voter_time_up', 'voter_moved_to_position', 'voter_answer_number', 'voter_close_notification');

        $delay = LiveVotingConfig::get('request_frequency');
        if (is_numeric($delay)) {
            $delay = ((float) $delay);
        } else {
            $delay = 1;
        }
        $delay *= 1000;

        $mathJaxSetting = new ilSetting("MathJax");
        $settings = array(
            'use_mathjax' => (bool) $mathJaxSetting->get("enable"),
            'debug' => false,
            'delay' => $delay,
        );

        LiveVotingJs::getInstance()->api($this, array(ilObjPluginDispatchGUI::class))->addSettings($settings)->name('Voter')->addTranslations($t)->init()->setRunCode();


        LiveVotingJs::getInstance()->api($this)->name('SingleVote')->category('QuestionTypes/SingleVote')
            ->addLibToHeader('jquery.ui.touch-punch.min.js')->init();

        $DIC->ui()->mainTemplate()->addCss("Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/customUI/MultiLineNewInputGUI/css/multi_line_new_input_gui.css");
        $DIC->ui()->mainTemplate()->addJavaScript("Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/customUI/MultiLineNewInputGUI/js/multi_line_new_input_gui.js");

        $DIC->ui()->mainTemplate()->addJavaScript('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/js/xlvoVoter.js');

        $DIC->ui()->mainTemplate()->addJavaScript('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/js/QuestionTypes/NumberRange/xlvoNumberRange.js');
        $DIC->ui()->mainTemplate()->addJavaScript('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/js/QuestionTypes/SingleVote/xlvoSingleVote.js');
        $DIC->ui()->mainTemplate()->addJavaScript('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/js/QuestionTypes/FreeOrder/xlvoFreeOrder.js');
        $DIC->ui()->mainTemplate()->addJavaScript('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/js/QuestionTypes/FreeInput/xlvoFreeInput.js');
        $DIC->ui()->mainTemplate()->addJavaScript('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/js/QuestionTypes/CorrectOrder/xlvoCorrectOrder.js');
        LiveVotingJs::getInstance()->api($this)->addLibToHeader('bootstrap-slider.js');
        LiveVotingJs::getInstance()->api($this)->name('CorrectOrder')->category('QuestionTypes/CorrectOrder')->init();
        LiveVotingJs::getInstance()->api($this)->name('FreeInput')->category('QuestionTypes/FreeInput')->init();
        LiveVotingJs::getInstance()->api($this)->name('FreeOrder')->category('QuestionTypes/FreeOrder')->init();
    }

    /**
     * @throws ilTemplateException
     */
    public function showVotingTemplate(): void
    {
        global $DIC;

        $DIC->ui()->mainTemplate()->setVariable("PLAYER_CONTENT", $this->getVoterPlayerTemplate()->get());

        $DIC->ui()->mainTemplate()->fillCssFiles();
        $DIC->ui()->mainTemplate()->fillJavaScriptFiles();
        $DIC->ui()->mainTemplate()->fillOnLoadCode();
        $DIC->ui()->mainTemplate()->printToStdout('DEFAULT', false, true);
    }

    /**
     * @throws ilSystemStyleException
     * @throws ilTemplateException
     * @throws LiveVotingException
     * @throws ilException
     */
    public function getHTML(): void
    {
        $template = $this->live_voting->getMode()->getInnerTemplate();
        if (
            $this->live_voting->usesNewUI()
        ) {
            $template .= '_new';
        }

        $tpl_voting = new ilTemplate($this->getPluginObject()->getDirectory() . '/templates/default/Voter/tpl.' . $template . '.html', true, true);
        $this->setVotingTemplate($tpl_voting);

        if ($this->getLiveVoting()->getPlayer()->isFrozen()) {
            $this->getVotingTemplate()->setVariable('TITLE', $this->txt('voter_header_frozen'));
            $this->getVotingTemplate()->setVariable('DESCRIPTION', $this->txt('voter_info_frozen'));
            $this->getVotingTemplate()->setVariable('COUNT', (string) $this->getLiveVoting()->countQuestions());
            $this->getVotingTemplate()->setVariable('POSITION', (string) $this->getLiveVoting()->getQuestionPosition());
            $this->getVotingTemplate()->setVariable('PIN', $this->getLiveVoting()->getPin());
            $this->getVotingTemplate()->setVariable('GLYPH', '<span class="glyphicon glyphicon-pause"></span>');
            echo $this->getVotingTemplate()->get();
            exit();
        } else {
            switch ($this->getLiveVoting()->getPlayer()->getStatus()) {
                case LiveVotingPlayer::STAT_STOPPED:
                    $this->getVotingTemplate()->setVariable('TITLE', $this->txt('voter_header_stopped'));
                    $this->getVotingTemplate()->setVariable('DESCRIPTION', $this->txt('voter_info_stopped'));
                    $this->getVotingTemplate()->setVariable('COUNT', (string) $this->getLiveVoting()->countQuestions());
                    $this->getVotingTemplate()->setVariable('POSITION', (string) $this->getLiveVoting()->getQuestionPosition());
                    $this->getVotingTemplate()->setVariable('PIN', $this->getLiveVoting()->getPin());
                    break;
                case LiveVotingPlayer::STAT_RUNNING:
                    $question = $this->getLiveVoting()->getPlayer()->getActiveVotingObject();
                    if ($this->live_voting->usesNewUI()) {
                        $this->getVotingTemplate()->setVariable('TITLE', $question->getTitle());
                        $this->getVotingTemplate()->setVariable('DESCRIPTION', $question->getQuestionForPresentation());
                    } else {
                        $this->getVotingTemplate()->setVariable('TITLE', $question->getTitle());
                    }
                    $this->getVotingTemplate()->setVariable('COUNT', (string) $this->getLiveVoting()->countQuestions());
                    $this->getVotingTemplate()->setVariable('POSITION', (string) $this->getLiveVoting()->getQuestionPosition());
                    $this->getVotingTemplate()->setVariable('PIN', $this->getLiveVoting()->getPin());

                    $xlvoQuestionTypesGUI = LiveVotingQuestionTypesUI::getInstance($this->getLiveVoting()->getPlayer());
                    if (!$this->live_voting->usesNewUI() && $xlvoQuestionTypesGUI->isShowQuestion()) {
                        $this->getVotingTemplate()->setCurrentBlock('question_text');
                        $this->getVotingTemplate()->setVariable('QUESTION_TEXT', $question->getQuestionForPresentation());
                        $this->getVotingTemplate()->parseCurrentBlock();
                    }
                    $this->getVotingTemplate()->setVariable('QUESTION', $xlvoQuestionTypesGUI->getMobileHTML());
                    $this->getVotingTemplate()->setVariable('QTYPE', $question->getQuestionTypeLabel());
                    $this->getVotingTemplate()->setVariable('QTYPE_DISPLAY', 'display');
                    break;
                case LiveVotingPlayer::STAT_START_VOTING:
                    $this->getVotingTemplate()->setVariable('TITLE', $this->txt('voter_header_start'));
                    $this->getVotingTemplate()->setVariable('DESCRIPTION', $this->txt('voter_info_start'));

                    if ($this->getLiveVoting()->getMode()->getMode() != LiveVotingMode::CHALLENGE_MODE) {
                        $this->getVotingTemplate()->setVariable('GLYPH', '<span class="glyphicon glyphicon-pause"></span>');
                    } else {
                        $this->getVotingTemplate()->setVariable('ONLINE_TEXT', vsprintf($this->plugin_object->txt("start_online"), [LiveVotingVoter::countVoters($this->live_voting->getPlayer()->getId())]));
                        $this->getVotingTemplate()->setVariable('N_QUESTIONS', $this->live_voting->countQuestions() . " " . $this->plugin_object->txt("player_voting_list"));
                    }

                    break;
                case LiveVotingPlayer::STAT_END_VOTING:
                    if ($this->getLiveVoting()->getMode()->getMode() != LiveVotingMode::CHALLENGE_MODE) {
                        $this->getVotingTemplate()->setVariable('TITLE', $this->txt('voter_header_end'));
                        $this->getVotingTemplate()->setVariable('DESCRIPTION', $this->txt('voter_info_end'));;
                        $this->getVotingTemplate()->setVariable('GLYPH', '<span class="glyphicon glyphicon-stop"></span>');
                    } elseif ($this->live_voting->usesNewUI()) {
                        $this->getVotingTemplate()->setVariable('TITLE', $this->txt('challenge_final_results'));
                        $this->getVotingTemplate()->setVariable('DESCRIPTION', $this->txt('challenge_final_info'));

                        $tpl_final = new ilTemplate($this->getPluginObject()->getDirectory() . '/templates/default/Player/tpl.final_results_new.html', true, true);
                        LiveVotingDisplayPlayerUI::fillFinalResults($tpl_final, $this->live_voting, false, LiveVotingParticipant::getInstance()->getIdentifier());
                        $this->getVotingTemplate()->setVariable('QUESTION', $tpl_final->get());
                    } else {
                        $this->getVotingTemplate()->setVariable('TITLE', $this->txt('voter_header_end'));
                        $this->getVotingTemplate()->setVariable('DESCRIPTION', $this->txt('voter_info_end'));;

                        $tpl_scoreboard = new ilTemplate($this->getPluginObject()->getDirectory() . '/templates/default/Voter/tpl.scoreboard' . ($this->live_voting->usesNewUI() ? '_new' : '') . '.html', true, false);

                        $players = LiveVotingPlayer::getPlayersForScoreboard($this->live_voting->getPlayer());

                        $html = '';
                        foreach ($players as $player) {
                            $tpl_scoreboard_points = new ilTemplate($this->getPluginObject()->getDirectory() . '/templates/default/Voter/tpl.scoreboard_score' . ($this->live_voting->usesNewUI() ? '_new' : '') . '.html', true, false);
                            $tpl_scoreboard_points->setVariable('PLAYER', htmlspecialchars((string) $player['nickname'], ENT_QUOTES));
                            $tpl_scoreboard_points->setVariable('POINTS', $player['points']);
                            $tpl_scoreboard_points->setVariable('POINTS_UNIT', $this->txt('scoreboard_points_unit'));
                            $html .= $tpl_scoreboard_points->get();
                        }

                        $tpl_scoreboard->setVariable('POINTS', $html);

                        $this->getVotingTemplate()->setVariable('QUESTION', $tpl_scoreboard->get());
                    }

                    break;
                case LiveVotingPlayer::STAT_FROZEN:
                    $this->getVotingTemplate()->setVariable('TITLE', $this->txt('voter_header_frozen'));
                    $this->getVotingTemplate()->setVariable('DESCRIPTION', $this->txt('voter_info_frozen'));
                    $this->getVotingTemplate()->setVariable('COUNT', (string) $this->getLiveVoting()->countQuestions());
                    $this->getVotingTemplate()->setVariable('POSITION', (string) $this->getLiveVoting()->getQuestionPosition());
                    $this->getVotingTemplate()->setVariable('PIN', $this->getLiveVoting()->getPin());
                    $this->getVotingTemplate()->setVariable('GLYPH', '<span class="glyphicon glyphicon-pause"></span>');
                    break;
                case LiveVotingPlayer::STAT_SCOREBOARD:
                    if ($this->live_voting->usesNewUI()) {
                        $this->renderClosedChallengeQuestion();
                        break;
                    }

                    $this->getVotingTemplate()->setVariable('TITLE', $this->txt('voter_header_scoreboard'));

                    $tpl_scoreboard = new ilTemplate($this->getPluginObject()->getDirectory() . '/templates/default/Voter/tpl.scoreboard' . ($this->live_voting->usesNewUI() ? '_new' : '') . '.html', true, false);

                    $players = LiveVotingPlayer::getPlayersForScoreboard($this->live_voting->getPlayer());

                    $html = '';
                    foreach ($players as $player) {
                        $tpl_scoreboard_points = new ilTemplate($this->getPluginObject()->getDirectory() . '/templates/default/Voter/tpl.scoreboard_score' . ($this->live_voting->usesNewUI() ? '_new' : '') . '.html', true, false);
                        $tpl_scoreboard_points->setVariable('PLAYER', htmlspecialchars((string) $player['nickname'], ENT_QUOTES));
                        $tpl_scoreboard_points->setVariable('POINTS', $player['points']);
                        $tpl_scoreboard_points->setVariable('POINTS_UNIT', $this->txt('scoreboard_points_unit'));
                        $html .= $tpl_scoreboard_points->get();
                    }

                    $tpl_scoreboard->setVariable('POINTS', $html);
                    
                    $this->getVotingTemplate()->setVariable('QUESTION', $tpl_scoreboard->get());

                    break;


            }
            echo $this->getVotingTemplate()->get();
            exit();
        }
    }

    /**
     * New UI challenge, question closed (countdown over, voting ended by the presenter or everybody answered):
     * feedback on the voter's own answer, their place and the scoreboard with their row highlighted.
     *
     * @throws LiveVotingException
     * @throws ilTemplateException
     * @throws ilSystemStyleException
     * @throws ilException
     */
    private function renderClosedChallengeQuestion(): void
    {
        $player = $this->live_voting->getPlayer();
        $question = $player->getActiveVotingObject();
        $own_identifier = LiveVotingParticipant::getInstance()->getIdentifier();

        $this->getVotingTemplate()->setVariable('TITLE', $question->getTitle());
        $this->getVotingTemplate()->setVariable('DESCRIPTION', $question->getQuestionForPresentation());

        $html = '';
        $question_ui = LiveVotingQuestionTypesUI::getInstance($player);
        if ($question_ui instanceof LiveVotingSingleVotePlayerGUI) {
            $html .= $question_ui->getChallengeFeedbackHTML();
        }

        $players = LiveVotingPlayer::getPlayersForScoreboard($player);
        $place = LiveVotingDisplayPlayerUI::getScoreboardPlace($players, $own_identifier);
        if ($place > 0) {
            $html .= '<p class="xlvo-own-place">' . sprintf($this->txt('challenge_your_place'), $place, count($players)) . '</p>';
        }

        $tpl_scoreboard = new ilTemplate($this->getPluginObject()->getDirectory() . '/templates/default/Voter/tpl.scoreboard_new.html', true, false);
        $tpl_scoreboard->setVariable('SCOREBOARD_TITLE', $this->txt('voter_header_scoreboard'));
        $tpl_scoreboard->setVariable('POINTS', LiveVotingDisplayPlayerUI::renderNewUIScoreboardRows($players, $own_identifier));
        $html .= $tpl_scoreboard->get();

        $this->getVotingTemplate()->setVariable('QUESTION', $html);
    }

    /**
     * @throws ilCtrlException
     * @throws ilTemplateException
     * @throws ilSystemStyleException
     * @throws LiveVotingException
     */
    public function requestPin(): void
    {
        global $DIC;

        if (isset($_POST["pin_input"])) {
            $this->checkPin();
        }

        $tpl = new ilTemplate(ilLiveVotingPlugin::getInstance()->getDirectory() . '/templates/default/Voter/tpl.pin.html', true, false);
        $DIC->ui()->mainTemplate()->addCss('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/default/Voter/pin.css');
        $DIC->ui()->mainTemplate()->addJavaScript('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/default/Voter/pin.js');
        $pin_form = new ilPropertyFormGUI();
        $pin_form->setFormAction($DIC->ctrl()->getLinkTarget($this, 'checkPin'));
        // Same order in the DOM as on screen: Send first, then Back.
        $pin_form->addCommandButton('checkPin', $this->txt('voter_send'));
        $pin_form->addCommandButton('#', $this->txt('common_back'), "pinBackButton");

        $te = new ilTextInputGUI($this->txt('voter_pin_input'), 'pin_input');
        $te->setMaxLength(4);

        if ($this->pin_error !== '') {
            $te->setAlert($this->txt($this->pin_error));
        }

        $pin_form->addItem($te);

        $tpl->setVariable('TITLE', $this->txt('player_start_voting'));
        $tpl->setVariable('FORM', $this->linkFieldError($pin_form->getHTML(), 'pin_input'));


        $this->setVoterPlayerTemplate($tpl);

        $this->prepareFrameworkTemplate();
        $this->setVoterPlayerTemplate($tpl);

        $this->showVotingTemplate();
    }

    /**
     * @throws LiveVotingException
     * @throws ilCtrlException
     */
    public function requestNickname(): void
    {
        global $DIC;

        $receivingNickname = $_SERVER['REQUEST_METHOD'] == "POST" && isset($_POST['nickname_input']);
        $nickname_missing = false;

        if ($receivingNickname) {
            $nickname_missing = !$this->collectNickname();
        }

        // Show nickname form
        $tpl = new ilTemplate(ilLiveVotingPlugin::getInstance()->getDirectory() . '/templates/default/Voter/tpl.nickname' . ($this->live_voting->usesNewUI() ? '_new' : '') . '.html', true, false);
        $DIC->ui()->mainTemplate()->addCss('Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/default/Voter/pin.css'); // Por ahora usamos el mismo css que el de pin
        $nickname_form = new ilPropertyFormGUI();
        $nickname_form->setFormAction($DIC->ctrl()->getLinkTarget($this, 'requestNickname'));
        $nickname_form->addCommandButton('requestNickname', $this->txt('voter_send'));

        $te = new ilTextInputGUI($this->txt('voter_nickname_input'), 'nickname_input');
        $te->setMaxLength(50);
        $te->setRequired(true);
        if ($nickname_missing) {
            $te->setAlert($DIC->language()->txt('msg_input_is_required'));
        } elseif ($DIC->http()->wrapper()->query()->has(self::NICKNAME_REMOVED_PARAM)) {
            $te->setAlert($this->txt('voter_nickname_removed'));
        }
        $nickname_form->addItem($te);

        $tpl->setVariable('TITLE', $this->txt('player_start_voting'));
        // ilTextInputGUI cannot set an autocomplete token: add it so browsers can offer the voter's nickname.
        $tpl->setVariable('FORM', str_replace('id="nickname_input"', 'id="nickname_input" autocomplete="nickname"', $this->linkFieldError($nickname_form->getHTML(), 'nickname_input')));


        $this->setVoterPlayerTemplate($tpl);

        $this->prepareFrameworkTemplate();
        $this->setVoterPlayerTemplate($tpl);

        $this->showVotingTemplate();
    }

    /**
     * Saves the nickname and redirects to the voting. Returns false, without saving, when it is empty or only blanks.
     */
    protected function collectNickname(): bool
    {
        global $DIC;

        $nickname = trim(LiveVotingUtils::removeUnsupportedCharacters((string) filter_input(INPUT_POST, 'nickname_input')));

        if ($nickname === '') {
            return false;
        }

        LiveVotingParticipant::getInstance()->setNickname($nickname, $this->live_voting->getPlayer()->getId());

        $DIC->ctrl()->redirect($this, 'startVoterPlayer');

        return true;
    }

    /**
     * @return void
     * @throws LiveVotingException
     * @throws ilCtrlException
     */
    protected function checkPin()
    {
        global $DIC;

        $param_manager = ParamManager::getInstance();

        $pin = trim((string) filter_input(INPUT_POST, 'pin_input'));
        $live_voting = LiveVoting::getLiveVotingFromPin($pin);
        $pin_error = $this->getPinErrorKey($live_voting);

        if ($pin_error === '') {
            $this->setLiveVoting($live_voting);
            $param_manager->setPin($pin);

            $DIC->ctrl()->redirect($this, 'startVoterPlayer');
        } else {
            // Shown by requestPin() in this same request: no redirect, so the message is not lost.
            $param_manager->setPin('');
            $this->pin_error = $pin_error;
        }
    }

    /**
     * ilPropertyFormGUI shows a field error next to the field but not tied to it: mark the field invalid,
     * describe it by the message and focus it, so a screen reader reads the error with the field.
     */
    private function linkFieldError(string $form_html, string $field_id): string
    {
        $alert = '<div class="help-block alert alert-danger" aria-describedby="' . $field_id . '" role="alert">';
        if (strpos($form_html, $alert) === false) {
            return $form_html;
        }

        $form_html = str_replace($alert, '<div class="help-block alert alert-danger" id="' . $field_id . '_error" role="alert">', $form_html);

        return str_replace(
            'id="' . $field_id . '"',
            'id="' . $field_id . '" aria-invalid="true" aria-describedby="' . $field_id . '_error" autofocus',
            $form_html
        );
    }

    /**
     * Returns the language key of the message for a PIN that cannot be used, or an empty string.
     */
    private function getPinErrorKey(?LiveVoting $live_voting): string
    {
        if ($live_voting === null) {
            return 'voter_msg_validation_error_pin_3';
        }

        if (!$live_voting->isOnline()) {
            return 'voter_msg_validation_error_pin_1';
        }

        return '';
    }

    protected function txt(string $key): string
    {
        return $this->getPluginObject()->txt($key);
    }

    /*
     * Getters and Setters
     */

    public function getPluginObject(): ilLiveVotingPlugin
    {
        return $this->plugin_object;
    }

    public function setPluginObject(ilLiveVotingPlugin $plugin_object): void
    {
        $this->plugin_object = $plugin_object;
    }

    public function getLiveVoting(): LiveVoting
    {
        return $this->live_voting;
    }

    public function setLiveVoting(LiveVoting $live_voting): void
    {
        $this->live_voting = $live_voting;
    }

    public function getVoterPlayerTemplate(): ilTemplate
    {
        return $this->voter_template;
    }

    public function setVoterPlayerTemplate(ilTemplate $framework_template): void
    {
        $this->voter_template = $framework_template;
    }

    public function getVotingTemplate(): ilTemplate
    {
        return $this->voting_template;
    }

    public function setVotingTemplate(ilTemplate $voting_template): void
    {
        $this->voting_template = $voting_template;
    }

    /**
     * @throws LiveVotingException
     * @throws Exception
     */
    protected function getVotingData(): void
    {
        global $DIC;

        if ($this->live_voting->getMode()->getMode() == LiveVotingMode::CHALLENGE_MODE) {
            $player = $this->live_voting->getPlayer();

            if ($this->live_voting->isNicknames() && LiveVotingParticipant::getInstance()->getNickname($player->getId()) == "") {
                // The voter was already in the voting, so the presenter removed the nickname: say so on the nickname form.
                $DIC->ctrl()->setParameterByClass(LiveVotingPlayerGUI::class, self::NICKNAME_REMOVED_PARAM, 1);
                $redirect = $DIC->ctrl()->getLinkTargetByClass(["ilObjPluginDispatchGUI", "LiveVotingPlayerGUI"], 'requestNickname');
                $DIC->ctrl()->clearParameterByClass(LiveVotingPlayerGUI::class, self::NICKNAME_REMOVED_PARAM);
                LiveVotingJs::sendResponse([
                    'redirect' => $redirect
                ]);

                return;
            }
        }

        // The new challenge UI needs to know who is connected to close a question once everybody has answered.
        $is_new_ui_challenge = $this->live_voting->usesNewUI()
            && $this->live_voting->getMode()->getMode() == LiveVotingMode::CHALLENGE_MODE;
        if ($this->live_voting->isShowAttendees() || $is_new_ui_challenge) {
            LiveVotingVoter::register($this->live_voting->getPlayer()->getId());
        }

        LiveVotingJs::sendResponse($this->live_voting->getPlayer()->getPlayerDataForVoter());
    }
}
