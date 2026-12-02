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

namespace LiveVoting\Utils;

use DateTime;
use DateTimeZone;
use Exception;
use LiveVoting\questions\LiveVotingQuestionOption;

/**
 *  Class LiveVotingUtils
 * @authors Jesús Copado, Daniel Cazalla, Saúl Díaz, Juan Aguilar <info@surlabs.es>
 */
class LiveVotingUtils
{
    /**
     * Caption for a button that only shows an icon: the icon is hidden from screen readers and the label is read instead.
     */
    public static function getIconCaption(string $glyph, string $label): string
    {
        return '<span class="glyphicon glyphicon-' . $glyph . '" aria-hidden="true"></span>'
            . '<span class="sr-only">' . htmlspecialchars($label, ENT_QUOTES, 'UTF-8') . '</span>';
    }

    /**
     * JS call that hands the option editor its translated row actions ("Remove Options 2"…).
     */
    public static function getFormTranslationsJs(): string
    {
        $plugin = \ilLiveVotingPlugin::getInstance();
        $translations = [];
        foreach (['add', 'remove', 'up', 'down'] as $action) {
            $translations[$action] = $plugin->txt('editor_option_' . $action);
        }

        return 'xlvoForms.setTranslations(' . json_encode($translations, JSON_HEX_APOS | JSON_HEX_QUOT | JSON_HEX_TAG | JSON_HEX_AMP) . ');';
    }

    /**
     * @throws Exception
     */
    public static function getTime(): int
    {
        $time = new DateTime("now", new DateTimeZone("Europe/Berlin"));

        return $time->getTimestamp();
    }


    /**
     * This method is a better alternative to ilUtil::secureString because ensure that the tag is really a tag and not a comparator.
     *
     * @param string $a_str
     * @return string
     */
    public static function secureString(string $a_str): string
    {
        $sec_tags = ["strong",
            "em",
            "u",
            "strike",
            "ol",
            "li",
            "ul",
            "p",
            "div",
            "i",
            "b",
            "code",
            "sup",
            "sub",
            "pre",
            "gap",
            "a",
            "img",
            "bdo"
        ];

        return preg_replace_callback('/<[^>]*>/', function ($matches) use ($sec_tags) {
            if (in_array($matches[0], $sec_tags)) {
                return $matches[0];
            } else {
                return '';
            }
        }, self::removeUnsupportedCharacters($a_str));
    }

    /**
     * The plugin tables use a 3-byte utf8 charset, so 4-byte characters such as most emojis make the insert fail.
     * Combining marks left without a base character after removing them are dropped too.
     */
    public static function removeUnsupportedCharacters(string $a_str): string
    {
        $str = preg_replace('/[\x{10000}-\x{10FFFF}]/u', '', $a_str) ?? '';

        return preg_replace('/(?<=^|\s)\p{M}+/u', '', $str) ?? '';
    }

    public static function _solveKeyBracketsBug(string $text): string
    {
        $text1 = str_replace("{", "&#123;", $text);

        return str_replace("}", "&#125;", $text1);
    }
}