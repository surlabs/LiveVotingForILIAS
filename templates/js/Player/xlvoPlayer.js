/**
 * Class xlvoPlayer
 * @type {{}}
 */
var xlvoPlayer = {
    init: function (json) {
        var config = json,
            replacer = new RegExp("amp;", "g");
        config.base_url = config.base_url.replace(replacer, "");
        this.config = config;
        this.ready = true;
        xlvoPlayer.log(this.config);

        if (
            xlvoPlayer.config.use_mathjax &&
            typeof MathJax !== "undefined" && MathJax.version &&
            MathJax.version.charAt(0) !== "3"
        ) {
            MathJax.Hub.Config({
                "HTML-CSS": { scale: 80 },
            });
        }
    },
    mathjax_config: {
        "HTML-CSS": { scale: 80 },
    },
    buttons_handled: false,
    toolbar_loaded: false,
    delay: 1000,
    counter: 1,
    timeout: null,
    request_pending: false,
    forced_update_interval: 10,
    countdown_running: false,
    config: {
        base_url: "",
        voter_count_element_id: "",
        lng: {
            voting_confirm_reset: "Reset?",
        },
        status_running: -1,
        use_mathjax: false,
        debug: false,
        isChallenge: false
    },
    player: {
        is_first: true,
        is_last: false,
        status: -1,
        active_voting_id: -1,
        show_results: false,
        frozen: true,
        votes: 0,
        last_update: 0,
        attendees: 0,
        countdown: 0,
        is_countdown_infinite: false,
        has_countdown: false,
        xlvo_ppt: false,
    },
    player_html: null,
    freeze_nickname_list: false,
    run: function () {
        xlvoPlayer.log("running player");
        this.registerElements();
        this.getPlayerData();
    },
    handleFullScreen: function () {
        var jq_target = $("div.ilTabsContentOuter");
        if (xlvoPlayer.config.xlvo_ppt == false) {
            this.btn_close_fullscreen.parent().hide();
            var target = jq_target[0];
            var self = this;
            this.btn_start_fullscreen.click(function (e) {
                e.preventDefault();
                if (screenfull.enabled) {
                    screenfull.request(target);
                }
            });
            this.btn_close_fullscreen.click(function (e) {
                e.preventDefault();
                if (screenfull.enabled) {
                    screenfull.exit(target);
                }
            });

            if (screenfull.enabled) {
                document.addEventListener(
                    screenfull.raw.fullscreenchange,
                    function () {
                        if (!screenfull.isFullscreen) {
                            jq_target.removeClass("xlvo-fullscreen");
                            self.btn_start_fullscreen.parent().show();
                            self.btn_close_fullscreen.parent().hide();
                        } else {
                            jq_target.addClass("xlvo-fullscreen");
                            self.btn_start_fullscreen.parent().hide();
                            self.btn_close_fullscreen.parent().show();
                        }

                    }
                );
            }
        } else {
            this.btn_start_fullscreen.parent().hide();
            this.btn_close_fullscreen.parent().hide();
            jq_target.addClass("xlvo-fullscreen");
        }
    },
    registerElements: function () {
        if (xlvoPlayer.config.xlvo_ppt == false) {
            $(document).keydown(function (e) {
                // Shortcuts are for presentation remotes. Never with a modifier, and never while a field or widget
                // that uses the keys itself has the focus. The single character "b" only acts while no control has
                // the focus at all, so it never fires while someone types or moves through the page.
                var active = document.activeElement;
                var page_focused = !active || active === document.body || active === document.documentElement;
                if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey
                    || $(active).is('input, textarea, select, [contenteditable], [contenteditable] *, [role=slider], [role=textbox], [role=combobox], [role=listbox], [role=menu], [role=menuitem], [role=tab]')
                    || (e.which === 66 && !page_focused)) {
                    return;
                }
                switch (e.which) {
                    case xlvoPlayer.config.keyboard.toggle_results:
                        xlvoPlayer.callPlayer("toggle_results");
                        break;
                    case xlvoPlayer.config.keyboard.toggle_freeze:
                        xlvoPlayer.callPlayer("toggle_freeze");
                        break;
                    case 66: // b
                        xlvoPlayer.callPlayer("toggle_freeze");
                        break;
                    case 33: // page up
                    case xlvoPlayer.config.keyboard.previous:
                        xlvoPlayer.callPlayer("previous");
                        break;
                    case 34: // page down
                    case xlvoPlayer.config.keyboard.next:
                        xlvoPlayer.callPlayer("next");
                        break;
                    default:
                        return;
                }
                e.preventDefault();
            });
        }

        this.btn_freeze = $("#btn-freeze");
        this.btn_previous = $("#btn-previous");
        this.btn_next = $("#btn-next");
        this.btn_unfreeze = $("#btn-unfreeze");
        this.btn_unfreeze.closest(".l-bar__group").hide();
        this.btn_reset = $("#btn-reset");
        this.btn_end_time = $("#btn-end_time");
        this.btn_end_time.hide();
        this.btn_next_cm = $("#btn-next_cm");
        this.btn_next_cm.hide();
        this.btn_terminate = $("#btn-terminate");
        this.btn_terminate.parent().hide();
        this.btn_reset.parent().attr("disabled", true);
        this.btn_hide_results = $("#btn-hide-results");
        this.btn_show_results = $("#btn-show-results");
        this.btn_toggle_pull = $("#btn-toggle-pull");
        this.btn_show_results.parent().hide();
        this.btn_start_fullscreen = $("#btn-start-fullscreen");
        this.btn_close_fullscreen = $("#btn-close-fullscreen");
        this.div_display_results = $("#xlvo-display-results");
        this.toolbar = $(".l-bar__space-keeper");
        this.toolbar.prepend(
            '<div id="xlvo_player_loading"><div class="bounce1"></div><div class="bounce2"></div><div class="bounce3"></div></div>'
        );
        this.toolbar_loader = $("#xlvo_player_loading");
        this.toolbar_loader.show();
        this.btn_freeze.click(function () {
            if (xlvoPlayer.btn_freeze.attr("disabled")) return false;
            xlvoPlayer.callPlayer("toggle_freeze");
            return false;
        });

        this.btn_unfreeze.click(function () {
            if (xlvoPlayer.btn_unfreeze.attr("disabled")) return false;
            xlvoPlayer.callPlayer("toggle_freeze");
            return false;
        });

        this.btn_hide_results.click(function () {
            if (xlvoPlayer.btn_hide_results.attr("disabled")) return false;
            xlvoPlayer.callPlayer("toggle_results");
            return false;
        });

        this.btn_show_results.click(function () {
            if (xlvoPlayer.btn_show_results.attr("disabled")) return false;
            xlvoPlayer.callPlayer("toggle_results");
            return false;
        });

        this.btn_reset.click(function () {
            if (xlvoPlayer.btn_reset.attr("disabled")) return false;
            if (window.confirm(xlvoPlayer.config.lng.voting_confirm_reset)) {
                xlvoPlayer.callPlayer("reset");
            }
            return false;
        });
        this.btn_next.click(function () {
            if (xlvoPlayer.btn_next.attr("disabled")) return false;
            xlvoPlayer.callPlayer("next");
            return false;
        });
        this.btn_previous.click(function () {
            if (xlvoPlayer.btn_previous.attr("disabled")) return false;
            xlvoPlayer.callPlayer("previous");
            return false;
        });
        if (this.btn_toggle_pull) {
            this.btn_toggle_pull.click(function () {
                if (xlvoPlayer.btn_toggle_pull.attr("disabled")) return false;
                xlvoPlayer.togglePull();
            });
        }
        this.btn_end_time.click(function () {
            if (xlvoPlayer.btn_end_time.attr("disabled")) return false;
            xlvoPlayer.callPlayer("end_time");
            return false;
        });
        this.btn_next_cm.click(function () {
            if (xlvoPlayer.btn_next_cm.attr("disabled")) return false;
            xlvoPlayer.callPlayer("next-cm");
            return false;
        });
        this.handleFullScreen();
    },
    initElements: function () {
        if (this.player.frozen) {
            this.btn_freeze.parent().hide();

            this.btn_unfreeze.closest(".l-bar__group").show();
            if (this.player.votes > 0) {
                this.btn_reset.removeAttr("disabled");
            } else {
                this.btn_reset.attr("disabled", "disabled");
            }
        } else {
            this.btn_unfreeze.closest(".l-bar__group").hide();
            this.btn_freeze.parent().show();
            this.btn_reset.attr("disabled", "disabled");
        }
        if (this.player.status !== 3) {
            if (this.player.show_results) {
                this.btn_hide_results.parent().show();
                this.btn_show_results.parent().hide();
                this.div_display_results.show();
            } else {
                this.btn_hide_results.parent().hide();
                this.btn_show_results.parent().show();
                this.div_display_results.hide();
            }
        } else {
            this.btn_hide_results.parent().hide();
            this.btn_show_results.parent().hide();
            this.div_display_results.hide();
        }
        if (this.player.is_last) {
            this.btn_next.attr("disabled", "disabled");
            this.btn_previous.removeAttr("disabled");
        }
        if (this.player.is_first) {
            this.btn_previous.attr("disabled", "disabled");
            this.btn_next.removeAttr("disabled");
        }
        if (!this.player.is_last && !this.player.is_first) {
            this.btn_next.removeAttr("disabled");
            this.btn_previous.removeAttr("disabled");
        }
        if (this.player.is_last && this.player.is_first) {
            this.btn_next.attr("disabled", "disabled");
            this.btn_previous.attr("disabled", "disabled");
        }
        if (this.player.attendees > 0) {
            var attendees = document.getElementById("xlvo-attendees");
            attendees.innerHTML = this.player.attendees;
        }
        this.syncDisabledState();
        this.restoreFocusAfterModal();
    },
    /**
     * The toolbar actions are links, where the disabled attribute means nothing to assistive technology:
     * mirror it as aria-disabled.
     */
    /**
     * The results are re-rendered while the QR modal is open, so the button that opened it may no longer exist when
     * the modal returns the focus: give it to the current PIN button instead of leaving it on the page body.
     */
    restoreFocusAfterModal: function () {
        if (xlvoPlayer.modal_focus_bound) {
            return;
        }
        xlvoPlayer.modal_focus_bound = true;
        document.addEventListener("close", function (event) {
            if (event.target.tagName !== "DIALOG") {
                return;
            }
            window.setTimeout(function () {
                var active = document.activeElement;
                if (!active || active === document.body || !document.body.contains(active)) {
                    $(".xlvo-results-meta-badge.zoom-action:visible").first().trigger("focus");
                }
            }, 0);
        }, true);
    },
    /**
     * Polite status region for the presenter page, created on first use.
     */
    announce: function (text) {
        var region = $("#xlvo_player_status");
        if (!region.length) {
            region = $('<div id="xlvo_player_status" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>').appendTo("body");
        }
        region.text("");
        window.setTimeout(function () {
            region.text(text);
        }, 100);
    },
    syncDisabledState: function () {
        $('[id^="btn-"]').not('button, input').each(function () {
            if (this.hasAttribute("disabled")) {
                this.setAttribute("aria-disabled", "true");
            } else {
                this.removeAttribute("aria-disabled");
            }
        });
    },
    startRequest: function () {
        xlvoPlayer.request_pending = true;
    },
    endRequest: function () {
        xlvoPlayer.request_pending = false;
    },
    isRequestPending: function () {
        return xlvoPlayer.request_pending;
    },
    clearTimeout: function () {
        if (xlvoPlayer.timeout) {
            xlvoPlayer.log("clear timeout");
            clearTimeout(xlvoPlayer.timeout);
        }
    },
    /**
     * The player HTML is replaced on every refresh, so new UI bars would jump to their new width.
     * Start each bar from its previous width and let the CSS transition move it; bars that grew flash.
     */
    animateNewUIBars: function (previousWidths, sameQuestion) {
        var bars = $("#xlvo-display-player .xlvo-new-ui .xlvo-bar-fill");
        if (!bars.length) {
            return;
        }
        bars.each(function (index) {
            var target = this.style.width;
            var key = xlvoPlayer.getNewUIBarKey(this, index);
            var previous = sameQuestion && previousWidths[key] !== undefined ? previousWidths[key] : "0%";
            if (previous === target) {
                return;
            }
            this.style.width = previous;
            this.getBoundingClientRect();
            this.style.width = target;
            if (sameQuestion && parseFloat(target) > parseFloat(previous)) {
                this.classList.remove("xlvo-bar-flash");
                this.getBoundingClientRect();
                this.classList.add("xlvo-bar-flash");
            }
        });
    },

    /**
     * Bars can be re-sorted between refreshes (priorities), so they are matched by a server-side key, not their position.
     */
    getNewUIBarKey: function (bar, index) {
        var key = $(bar).closest(".xlvo-bar-row-wrap").attr("data-xlvo-key");
        return key ? key : "#" + index;
    },

    /**
     * Identifies a control so the same one can be found again after the view is rendered anew.
     */
    getElementKey: function (element, $container) {
        if (element.id) {
            return "#" + CSS.escape(element.id);
        }
        var tag = element.tagName.toLowerCase();
        var data_key = element.getAttribute("data-key");
        if (data_key !== null) {
            return tag + '[data-key="' + CSS.escape(data_key) + '"]';
        }
        if (element.name) {
            return tag + '[name="' + CSS.escape(element.name) + '"]';
        }
        return { index: xlvoPlayer.getFocusables($container).indexOf(element) };
    },
    getFocusables: function ($container) {
        return $container.find("a[href], button, input, select, textarea, [tabindex]").toArray();
    },
    findByKey: function ($container, key) {
        if (typeof key === "string") {
            return $container.find(key)[0];
        }
        return key.index >= 0 ? xlvoPlayer.getFocusables($container)[key.index] : undefined;
    },
    /**
     * Votes arrive while the presenter works in the view: remember the focus and what was typed.
     */
    captureInteraction: function ($container) {
        var state = { values: [], focus: null, selection: null };
        $container.find('input[type="text"], textarea').each(function () {
            if (this.value !== "") {
                state.values.push({ key: xlvoPlayer.getElementKey(this, $container), value: this.value });
            }
        });
        var active = document.activeElement;
        if (active && active !== $container[0] && $container[0].contains(active)) {
            state.focus = xlvoPlayer.getElementKey(active, $container);
            if (typeof active.selectionStart === "number") {
                state.selection = [active.selectionStart, active.selectionEnd];
            }
        }
        return state;
    },
    restoreInteraction: function ($container, state) {
        state.values.forEach(function (entry) {
            var field = xlvoPlayer.findByKey($container, entry.key);
            if (field && field.value === "") {
                field.value = entry.value;
            }
        });
        if (state.focus === null) {
            return;
        }
        var target = xlvoPlayer.findByKey($container, state.focus);
        if (!target) {
            return;
        }
        target.focus({ preventScroll: true });
        if (state.selection && typeof target.setSelectionRange === "function") {
            try {
                target.setSelectionRange(state.selection[0], state.selection[1]);
            } catch (e) {
                // Some input types do not support a selection.
            }
        }
    },
    getPlayerData: function () {
        if (xlvoPlayer.isRequestPending()) {
            xlvoPlayer.log("Pause getPlayerData due to running POST");
            return;
        }
        xlvoPlayer.startRequest();
        $.get(xlvoPlayer.config.base_url, { cmd: "getPlayerData" })
            .done(function (data) {
                // Re-rendering in the middle of a categorize drag removes the dragged answer: wait for it to end.
                if (window.xlvoFreeInputCategorize && xlvoFreeInputCategorize.isBusy()) {
                    xlvoPlayer.timeout = setTimeout(xlvoPlayer.getPlayerData, xlvoPlayer.delay);
                    return;
                }
                xlvoPlayer.counter++;

                if (xlvoPlayer.player.has_countdown || (xlvoPlayer.player.is_countdown_infinite && data.player.status === 1)) {
                    xlvoPlayer.btn_end_time.show();
                } else {
                    xlvoPlayer.btn_end_time.hide();
                }

                if (data.player.status === 5) {
                    xlvoPlayer.btn_next_cm.show();
                } else {
                    xlvoPlayer.btn_next_cm.hide();
                }

                if (
                    xlvoPlayer.counter > xlvoPlayer.forced_update_interval || // Forced update of HTML
                    data.player_html !== xlvoPlayer.player_html || // Rendered player changed (e.g. a toolbar toggle)
                    data.player.last_update !== xlvoPlayer.player.last_update || // Player is out of sync
                    data.player.show_results !==
                    xlvoPlayer.player.show_results || // Show Results has changed
                    data.player.status !== xlvoPlayer.player.status || // player status has changed
                    data.player.active_voting_id !==
                    xlvoPlayer.player.active_voting_id || //Voting has changed
                    xlvoPlayer.player.has_countdown
                ) {
                    // countdown is running
                    var playerHtml = data.player_html;
                    if (
                        xlvoPlayer.player_html !== null &&
                        xlvoPlayer.player_html !== playerHtml
                    ) {
                        var node = $(playerHtml);
                        var previousNode = $(xlvoPlayer.player_html);

                        var $container = $("#xlvo-display-player");
                        var $oldQuestion = $container.find(".xlvo-question");
                        var $newQuestion = node.find(".xlvo-question");
                        var oldQuestionHtml = previousNode.find(".xlvo-question").html();
                        var newQuestionHtml = $newQuestion.html();
                        var questionChanged = (oldQuestionHtml || "") !== (newQuestionHtml || "");

                        if (!questionChanged && $oldQuestion.length && $newQuestion.length) {
                            $newQuestion.replaceWith($oldQuestion);
                        }

                        var $oldOptions = $container.find("#xlvo-display-options");
                        var $newOptions = node.find("#xlvo-display-options");
                        var oldOptionsHtml = previousNode.find("#xlvo-display-options").html();
                        var newOptionsHtml = $newOptions.html();
                        var optionsChanged = (oldOptionsHtml || "") !== (newOptionsHtml || "");

                        if (!optionsChanged && $oldOptions.length && $newOptions.length) {
                            $newOptions.replaceWith($oldOptions);
                        }

                        var previousBarWidths = {};
                        $container.find(".xlvo-new-ui .xlvo-bar-fill").each(function (index) {
                            previousBarWidths[xlvoPlayer.getNewUIBarKey(this, index)] = this.style.width;
                        });

                        var previousAnswerCount = $container.find(".xlvo-new-ui .xlvo-free-text-answer").length;
                        var interaction = xlvoPlayer.captureInteraction($container);

                        $container.empty().append(node);

                        if (!questionChanged) {
                            // Newest answers are on top: only the ones that just arrived slide in.
                            $container.find(".xlvo-new-ui .xlvo-free-text-answer")
                                .slice(0, Math.max(0, $container.find(".xlvo-new-ui .xlvo-free-text-answer").length - previousAnswerCount))
                                .addClass("is-new");
                        }

                        xlvoPlayer.animateNewUIBars(previousBarWidths, !questionChanged);

                        if (window.xlvoWordCloud) {
                            xlvoWordCloud.render($container);
                        }

                        if (xlvoPlayer.config.use_mathjax) {
                            il.Util.renderMathJax([document.getElementById('xlvo-display-player')]);
                        }

                        xlvoPlayer.restoreInteraction($container, interaction);

                        xlvoPlayer.counter = 0;
                        xlvoPlayer.buttons_handled = false;
                    }
                }
                xlvoPlayer.player = data.player;
                xlvoPlayer.player_html = data.player_html;
                xlvoPlayer.handleQuestionButtons(data.buttons_html);
                xlvoPlayer.initElements();

                xlvoPlayer.timeout = setTimeout(
                    xlvoPlayer.getPlayerData,
                    xlvoPlayer.delay
                );
            })
            .always(function () {
                xlvoPlayer.endRequest();
            });
    },

    handleSwitch: function () {
        xlvoPlayer.buttons_handled = false;
        xlvoPlayer.counter = 99;
        xlvoPlayer.endRequest();
    },

    /**
     * @param cmd
     * @param success
     * @param fail
     * @param voting_id
     */
    callPlayer: function (cmd, input_data) {
        if (xlvoPlayer.isRequestPending()) {
            xlvoPlayer.log("There is already a request");
        }

        xlvoPlayer.startRequest();
        xlvoPlayer.toolbar_loader.show();

        var input_data = input_data ? input_data : {};
        var post_data = $.extend({ call: cmd }, input_data);

        $.post(xlvoPlayer.config.base_url + "&cmd=apiCall", post_data).always(
            function () {
                xlvoPlayer.handleSwitch();
                xlvoPlayer.getPlayerData();
                //xlvoPlayer.endRequest();
            }
        );
    },
    /**
     * calls a custom button instance
     * @param button_id
     * @param data
     */
    callButton: function (button_id, data, attempt) {
        if (xlvoPlayer.isRequestPending()) {
            // The player polls every second, so a click often lands while a poll is in flight.
            // Retry shortly instead of silently dropping the click.
            attempt = attempt || 0;
            if (attempt < 30) {
                setTimeout(function () {
                    xlvoPlayer.callButton(button_id, data, attempt + 1);
                }, 100);
            }
            return;
        }
        xlvoPlayer.startRequest();
        xlvoPlayer.toolbar_loader.show();
        this.log("call Button: " + button_id);

        $.post(xlvoPlayer.config.base_url + "&cmd=apiCall", {
            call: "button",
            button_id: button_id,
            button_data: data,
        })
            .done(function (data) {})
            .fail(function (e) {
                console.log(e.responseText);
            })
            .always(function () {
                xlvoPlayer.handleSwitch();
                xlvoPlayer.getPlayerData();

                //xlvoPlayer.endRequest();
            });
    },
    /**
     * opens a question directly
     * @param id
     */
    open: function (id) {
        this.callPlayer("open", { xvi: id });
        return false;
    },
    /**
     * gets the current amount of attendees
     */
    updateAttendees: function () {
        if (xlvoPlayer.isRequestPending()) {
            return;
        }
        xlvoPlayer.startRequest();
        $.get(xlvoPlayer.config.base_url, { cmd: "getAttendees" })
            .done(function (data) {
                if (!xlvoPlayer.freeze_nickname_list) {
                    $("#xlvo-attendees").html(data.count);

                    // Rebuilding an unchanged list every second would take the focus away from the presenter.
                    var signature = JSON.stringify(data.nicknames);
                    if (signature !== xlvoPlayer.nickname_list_signature) {
                        xlvoPlayer.nickname_list_signature = signature;
                        xlvoPlayer.renderNicknames($("#xlvo-nickname-list"), data.nicknames);
                    }
                }

                xlvoPlayer.timeout = setTimeout(
                    xlvoPlayer.updateAttendees,
                    1000
                );
            })
            .always(function () {
                xlvoPlayer.endRequest();
            });
    },

    nickname_list_signature: null,

    renderNicknames: function ($list, nicknames) {
        var had_focus = $list[0] && $list[0].contains(document.activeElement);
        var interaction = xlvoPlayer.captureInteraction($list);
        var label = (xlvoPlayer.config.lng && xlvoPlayer.config.lng.start_remove_participant) || "%s";

        $list.empty();
        Object.entries(nicknames).forEach(([identifier, nickname]) => {
            var button = $("<button>", {
                type: "button",
                "class": "button-remove-voter",
                "data-player": identifier,
                "data-key": identifier,
                "aria-label": label.replace("%s", nickname),
                text: "X"
            }).on("click", function () {
                xlvoPlayer.removeVoter(this);
            });
            var well = $("<div>", { "class": "well text-center xlvo_list_nickname" }).append($("<span>").text(nickname), " ", button);
            $list.append($("<div>", { "class": "col-md-3" }).append(well));
        });

        xlvoPlayer.restoreInteraction($list, interaction);
        if (had_focus && !$list[0].contains(document.activeElement)) {
            // The participant whose button had the focus left: keep the focus in the list.
            var first = $list.find("button")[0];
            if (first) {
                first.focus();
            }
        }
    },

    removeVoter: function (element) {
        xlvoPlayer.freeze_nickname_list = true;

        let $element = $(element);

        $element.parent().css("opacity", "0.3");

        $.post(xlvoPlayer.config.base_url + "&cmd=removeVoter", { player: $element.data("player") });

        setTimeout(() => {
            xlvoPlayer.freeze_nickname_list = false;
        }, 1000);
    },

    /**
     * Handles some special functionality on startscreen
     */
    handleStartButton: function () {
        var btn = $(".xlvo-preview");
        btn.click(function (evt) {
            xlvoPlayer.clearTimeout();
            if (evt.shiftKey) {
                window.location.href = btn.attr("href") + "&preview=1&key=1";
                return false;
            }
            return true;
        });

        $(".xlvo-start-copy").click(function () {
            var copy_button = $(this);
            var label = copy_button.find(".xlvo-start-copy-label");
            var original_text = label.text();
            navigator.clipboard.writeText(copy_button.data("link")).then(function () {
                label.text(copy_button.data("copied"));
                xlvoPlayer.announce(copy_button.data("copied"));
                setTimeout(function () {
                    label.text(original_text);
                }, 2000);
            });
        });
    },
    /**
     * @param html
     */
    handleQuestionButtons: function (html) {
        if (xlvoPlayer.buttons_handled) {
            this.log("buttons already handled for this question");
            return;
        }
        var custom_toolbar_dom = $("<div/>").html(html).contents(),
            custom_toolbar_inner = custom_toolbar_dom.find(
                ".l-bar__space-keeper div"
            ),
            costom_buttons_count = custom_toolbar_inner.find(".btn").length,
            toolbar_inner = this.toolbar,
            dynamic_sep = toolbar_inner.find("li#dynamic_sep");

        if (costom_buttons_count < 1 || !html || html === "") {
            if (dynamic_sep.length > 0) {
                dynamic_sep.nextAll().remove();
                dynamic_sep.remove();
            }
            xlvoPlayer.log("there are no custom buttons");
            xlvoPlayer.log(html);
            xlvoPlayer.buttons_handled = true;
            xlvoPlayer.toolbar_loader.hide();
            return;
        }
        xlvoPlayer.log("there are custom buttons!");

        custom_toolbar_inner.find(".btn").each(function () {
            $(this).addClass("xlvo_custom_button");
        });

        if (dynamic_sep.length > 0) {
            xlvoPlayer.log("removing everything after separator");
            dynamic_sep.nextAll().remove();
        } else {
            xlvoPlayer.log("appending separator");
            toolbar_inner.append(
                "<li id='dynamic_sep' class='ilToolbarSeparator hidden-xs'></li>"
            );
        }

        toolbar_inner.append(custom_toolbar_inner.html());
        toolbar_inner.find(".xlvo_custom_button").on("click", function (e) {
            e.preventDefault();
            xlvoPlayer.callButton($(this).attr("id"), true);
        });

        xlvoPlayer.toolbar_loader.hide();
        xlvoPlayer.buttons_handled = true;
    },
    /**
     * Startes the counter
     * @param e
     * @param seconds
     */
    countdown: function (e, seconds) {
        e.preventDefault();
        xlvoPlayer.countdown_running = true;
        xlvoPlayer.log("Countdown started: " + seconds);
        xlvoPlayer.callPlayer("countdown", { seconds: seconds });
    },
    countdownCM: function (seconds) {
        xlvoPlayer.countdown_running = true;
        xlvoPlayer.log("Countdown started: " + seconds);
        xlvoPlayer.callPlayer("countdown", { seconds: seconds });
    },
    togglePull: function () {
        if (xlvoPlayer.timeout) {
            alert("Pull stopped");
            xlvoPlayer.clearTimeout();
            xlvoPlayer.timeout = false;
        } else {
            alert("Pull started");
            xlvoPlayer.getPlayerData();
        }
    },

    /**
     * @param data
     */
    log: function (data) {
        if (this.config.debug) {
            console.log(data);
        }
    },
    debug: function () {
        this.config.debug = true;
    },
    stop: function () {
        this.config.debug = false;
    },
};

setTimeout(function () {
    let prevent_2_click = false;

    $(document).on('click', '[modal-signal]', function () {
        if (prevent_2_click) {
            return;
        }

        prevent_2_click = true;

        let il_signal = $(this).attr('modal-signal');

        if (il_signal.length < 15) {
            const signal_element = $('#' + il_signal);
            if (signal_element.length > 0 && signal_element.attr('data-signal')) {
                il_signal = signal_element.attr('data-signal');
            }
        }

        $(this).trigger(il_signal,
            {
                'id' : il_signal, 'event' : 'click',
                'triggerer' : $(this),
                'options' : JSON.parse('[]')
            }
        );

        setTimeout(function () {
            prevent_2_click = false;
        }, 500);
    });
}, 200);
