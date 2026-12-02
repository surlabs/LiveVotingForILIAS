/**
 * Class xlvoVoter
 * @type {{}}
 */
var xlvoVoter = {
	notificationCounter: 0,
	notified_voting_id: null,
	init: function (json) {
		var config = json;
		var replacer = new RegExp('amp;', 'g');
		config.base_url = config.base_url.replace(replacer, '');
		this.config = config;
		this.ready = true;
		if (xlvoVoter.config.use_mathjax && typeof MathJax !== 'undefined' && MathJax.version && (MathJax.version.charAt(0) !== '3')) {
			MathJax.Hub.Config({
				"HTML-CSS": {scale: 80}
			});
		}
	},
	config: {
		base_url: '', // Base-URL for API-Calls
		cmd_voting_data: '', // loadVotingData
		lng: {
			player_seconds: 's',
			new_voting: 'New Voting',
			new_voting_message: 'A new voting has started.',
			seconds_left: 'seconds left',
			qtype_1_unvote: 'Unvote',
			qtype_1_vote: 'Vote',
		},
		debug: false,
		delay: 1000
	},
	player: {
		frozen: true,
		active_voting_id: 0,
		status: -1,
		countdown: 0,
		has_countdown: false,
		countdown_classname: ''
	},
	delay: 1000,
	counter: 0,
	forced_update: 300,
	timeout: null,
	data: null,
	run: function () {
		this.loadVotingData();
		this.initElements();
		this.initDynamicForms();
	},
	initElements: function () {
		this.countdown_element = $('#xlvo_countdown');
		this.player_element = $('#xlvo_voter_player');

		var nickname = $('.xlvo-nickname');
		nickname.attr('href', xlvoVoter.config.base_url + '&cmd=requestNickname');
		// An empty link would be a nameless tab stop.
		nickname.toggle(nickname.text().trim() !== '');
	},
	/**
	 * Choice forms need at least one selected option. The message stays visible until the voter picks one.
	 */
	validateNewUIForm: function (form) {
		var feedback = form.querySelector('.xlvo-answer-feedback');
		var has_selection = true;
		if (form.getAttribute('data-xlvo-require-selection') === '1') {
			has_selection = form.querySelector('input[name="option_ids[]"]:checked') !== null;
		} else if (form.getAttribute('data-xlvo-require-text') === '1') {
			has_selection = $('.xlvo-free-text-field', form).filter(function () {
				return this.value.trim() !== '';
			}).length > 0;
		} else {
			return true;
		}
		if (feedback) {
			feedback.hidden = has_selection;
			// The options (or text fields) are marked invalid and point at the message while it is shown.
			if (!feedback.id) {
				feedback.id = 'xlvo_answer_feedback';
			}
			var group = form.querySelector('.xlvo-option-cards[role="group"]');
			var targets = group ? [group] : Array.prototype.slice.call(form.querySelectorAll('.xlvo-free-text-field'));
			targets.forEach(function (target) {
				var described = (target.getAttribute('aria-describedby') || '').split(' ').filter(function (id) {
					return id !== '' && id !== feedback.id;
				});
				if (!has_selection) {
					described.push(feedback.id);
					target.setAttribute('aria-invalid', 'true');
				} else {
					target.removeAttribute('aria-invalid');
				}
				if (described.length) {
					target.setAttribute('aria-describedby', described.join(' '));
				} else {
					target.removeAttribute('aria-describedby');
				}
			});
		}
		return has_selection;
	},

	/**
	 * Short horizontal shake of the answer area when the voter submits nothing, as in the mockups.
	 */
	shakeNewUIForm: function (form) {
		var target = form.querySelector('.xlvo-free-text-inputs, .xlvo-option-cards') || form;
		target.classList.remove('xlvo-shake');
		void target.offsetWidth;
		target.classList.add('xlvo-shake');
	},

	/**
	 * "Change Answer" only reopens the form in the browser; the stored answer is replaced on the next submit.
	 */
	unlockNewUIForm: function (form) {
		form.classList.remove('is-locked');
		$('input, textarea, select, button', form).not('[type="hidden"]').prop('disabled', false);
		$('.is-submitted', form).removeClass('is-submitted');
		var submit_button = form.querySelector('.xlvo-submit-btn');
		if (submit_button && form.getAttribute('data-xlvo-submit-text')) {
			submit_button.textContent = form.getAttribute('data-xlvo-submit-text');
		}
		var change_button = form.querySelector('.xlvo-change-answer-btn');
		if (change_button) {
			change_button.disabled = true;
		}
		$(form).trigger('xlvo:unlocked');
		var first_input = form.querySelector('input:not([type="hidden"]), textarea');
		if (first_input) {
			first_input.focus();
		}
	},

	/**
	 * Free text (multi input): adds an empty answer field after the given row, or at the end.
	 */
	addFreeTextRow: function (form, after_row) {
		var rows = $('.xlvo-free-text-row', form);
		var row = rows.first().clone().removeClass('has-value');
		var index = parseInt(form.getAttribute('data-xlvo-next-index'), 10) || rows.length;
		form.setAttribute('data-xlvo-next-index', String(index + 1));
		row.find('.xlvo-free-text-field').val('').prop('disabled', false)
			.attr('id', 'xlvo_free_text_' + index)
			.attr('name', 'vote_multi_line_input[' + index + '][free_input]');
		row.find('label').attr('for', 'xlvo_free_text_' + index);
		row.find('input[type="hidden"]').val('').attr('name', 'vote_multi_line_input[' + index + '][vote_id]');
		row.find('.xlvo-word-hint').removeClass('is-visible');
		if (after_row && after_row.length) {
			row.insertAfter(after_row);
		} else {
			row.appendTo($('.xlvo-free-text-inputs', form));
		}
		xlvoVoter.refreshWordCounter(row.find('.xlvo-free-text-field')[0]);
		xlvoVoter.numberFreeTextRows(form);
		row.find('.xlvo-free-text-field').trigger('focus');
		return row;
	},

	/**
	 * Field labels follow the visible order ("Answer 1", "Answer 2"…) after adding or removing a field.
	 */
	numberFreeTextRows: function (form) {
		var label = (xlvoVoter.config.lng && xlvoVoter.config.lng.voter_answer_number) || '%s';
		$('.xlvo-free-text-row', form).each(function (i) {
			$(this).find('label').first().text(label.replace('%s', String(i + 1)));
		});
	},

	/**
	 * Word cloud: "12/30" next to the field, amber near the limit and red at it.
	 */
	refreshWordCounter: function (field) {
		var counter = field ? $(field).siblings('.xlvo-word-counter') : $();
		if (!counter.length) {
			return;
		}
		var max = parseInt($(field).closest('form').attr('data-xlvo-max-length'), 10) || 30;
		var length = field.value.length;
		counter.text(length + '/' + max)
			.toggleClass('is-near', length >= max - 6 && length < max)
			.toggleClass('is-full', length >= max);
	},

	/**
	 * Word cloud: an answer is a single word. A space works like Enter and opens the next field, and a pasted phrase is
	 * spread over one field per word, instead of silently gluing the words together.
	 */
	handleWordCloudInput: function (field) {
		var form = $(field).closest('form')[0];
		var row = $(field).closest('.xlvo-free-text-row');
		var max = parseInt(form.getAttribute('data-xlvo-max-length'), 10) || 30;
		var raw = field.value;

		if (/\s/.test(raw)) {
			var words = raw.split(/\s+/).filter(Boolean);
			field.value = (words[0] || '').slice(0, max);
			var rest = words.slice(1);
			var last_row = row;
			if (rest.length) {
				rest.forEach(function (word) {
					last_row = xlvoVoter.addFreeTextRow(form, last_row);
					var next_field = last_row.find('.xlvo-free-text-field')[0];
					next_field.value = word.slice(0, max);
					last_row.toggleClass('has-value', next_field.value !== '');
					xlvoVoter.refreshWordCounter(next_field);
				});
				xlvoVoter.flashWordHint(row);
			} else if (/\s$/.test(raw) && field.value) {
				xlvoVoter.addFreeTextRow(form, row);
			} else {
				xlvoVoter.flashWordHint(row);
			}
		} else if (raw.length > max) {
			// maxlength only guards typing; paste and autofill need the cut too.
			field.value = raw.slice(0, max);
		}

		xlvoVoter.refreshWordCounter(field);
	},

	flashWordHint: function (row) {
		var hint = row.find('.xlvo-word-hint');
		if (!hint.hasClass('is-visible')) {
			xlvoVoter.announce(hint.text().trim());
		}
		hint.addClass('is-visible');
		clearTimeout(hint.data('xlvo-timer'));
		hint.data('xlvo-timer', setTimeout(function () {
			hint.removeClass('is-visible');
		}, 2500));
	},

	/**
	 * Free text areas grow with their content, so a long answer is never cut behind a scrollbar.
	 */
	fitTextareas: function (scope) {
		$('.xlvo-new-ui textarea.xlvo-free-text-field', scope || document).each(function () {
			this.style.height = 'auto';
			this.style.height = (this.scrollHeight + 2) + 'px';
		});
	},

	/**
	 * Ranking items: the first one cannot move up and the last one cannot move down.
	 */
	updateMoveButtons: function (list) {
		var items = $(list).children('li');
		items.each(function (index) {
			$(this).find('.xlvo-move-up').prop('disabled', index === 0);
			$(this).find('.xlvo-move-down').prop('disabled', index === items.length - 1);
		});
	},
	/**
	 * Keyboard alternative to dragging the ranking items.
	 */
	moveItem: function (button) {
		var item = $(button).closest('li');
		var form = item.closest('form')[0];
		if (form && form.classList.contains('is-locked')) {
			return;
		}
		var up = button.classList.contains('xlvo-move-up');
		var sibling = up ? item.prev('li') : item.next('li');
		if (!sibling.length) {
			return;
		}
		if (up) {
			item.insertBefore(sibling);
		} else {
			item.insertAfter(sibling);
		}
		var list = item.parent();
		xlvoVoter.updateMoveButtons(list);

		var same = item.find(up ? '.xlvo-move-up' : '.xlvo-move-down')[0];
		var other = item.find(up ? '.xlvo-move-down' : '.xlvo-move-up')[0];
		(same.disabled ? other : same).focus();

		var message = xlvoVoter.config.lng.voter_moved_to_position || '%1$s: %2$s / %3$s';
		xlvoVoter.announce(message
			.replace('%1$s', item.attr('data-xlvo-label') || '')
			.replace('%2$s', String(item.index() + 1))
			.replace('%3$s', String(list.children('li').length)));
	},

	initDynamicForms: function () {
		$(document).off('click.xlvoMove', '#xlvo_voter_player .xlvo-move-btn')
			.on('click.xlvoMove', '#xlvo_voter_player .xlvo-move-btn', function () {
				xlvoVoter.moveItem(this);
			});
		$(document).off('sortupdate.xlvoMove', '#lvo_bar_movable')
			.on('sortupdate.xlvoMove', '#lvo_bar_movable', function () {
				xlvoVoter.updateMoveButtons(this);
			});

		var free_text = '#xlvo_voter_player .xlvo-new-ui .xlvo-free-text-form';
		$(document).off('keydown.xlvoNewUI', free_text + ' input.xlvo-free-text-field')
			.on('keydown.xlvoNewUI', free_text + ' input.xlvo-free-text-field', function (event) {
				var form = $(this).closest('form')[0];
				if (event.key !== 'Enter' || form.getAttribute('data-xlvo-multi') !== '1') {
					return;
				}
				event.preventDefault();
				if (!form.classList.contains('is-locked')) {
					xlvoVoter.addFreeTextRow(form, $(this).closest('.xlvo-free-text-row'));
				}
			});
		$(document).off('click.xlvoNewUI', free_text + ' .xlvo-free-text-add')
			.on('click.xlvoNewUI', free_text + ' .xlvo-free-text-add', function () {
				var form = $(this).closest('form')[0];
				if (!form.classList.contains('is-locked')) {
					xlvoVoter.addFreeTextRow(form, null);
				}
			});
		$(document).off('click.xlvoNewUI', free_text + ' .xlvo-free-text-remove')
			.on('click.xlvoNewUI', free_text + ' .xlvo-free-text-remove', function () {
				var form = $(this).closest('form')[0];
				if (form.classList.contains('is-locked')) {
					return;
				}
				var row = $(this).closest('.xlvo-free-text-row');
				if ($('.xlvo-free-text-row', form).length > 1) {
					// The removed field had the focus: move it to the field before, or the next one.
					var neighbour = row.prev('.xlvo-free-text-row').length ? row.prev('.xlvo-free-text-row') : row.next('.xlvo-free-text-row');
					row.remove();
					xlvoVoter.numberFreeTextRows(form);
					neighbour.find('.xlvo-free-text-field').trigger('focus');
				} else {
					row.find('.xlvo-free-text-field').val('').trigger('focus');
				}
			});
		$(document).off('input.xlvoNewUI', free_text + ' .xlvo-free-text-field')
			.on('input.xlvoNewUI', free_text + ' .xlvo-free-text-field', function () {
				if ($(this).closest('form').attr('data-xlvo-word-cloud') === '1') {
					xlvoVoter.handleWordCloudInput(this);
				}
				if (this.tagName === 'TEXTAREA') {
					xlvoVoter.fitTextareas($(this).parent());
				}
				$(this).closest('.xlvo-free-text-row').toggleClass('has-value', this.value.trim() !== '');
				var form = $(this).closest('form')[0];
				var feedback = form.querySelector('.xlvo-answer-feedback');
				if (feedback && !feedback.hidden) {
					xlvoVoter.validateNewUIForm(form);
				}
			});
		$(document).off('click.xlvoNewUI', '#xlvo_voter_player .xlvo-new-ui .xlvo-change-answer-btn')
			.on('click.xlvoNewUI', '#xlvo_voter_player .xlvo-new-ui .xlvo-change-answer-btn', function () {
				xlvoVoter.unlockNewUIForm($(this).closest('form')[0]);
			});
		$(document).off('change.xlvoNewUI', '#xlvo_voter_player .xlvo-new-ui .xlvo-answer-form input[name="option_ids[]"]')
			.on('change.xlvoNewUI', '#xlvo_voter_player .xlvo-new-ui .xlvo-answer-form input[name="option_ids[]"]', function () {
				var form = $(this).closest('form')[0];
				var feedback = form.querySelector('.xlvo-answer-feedback');
				if (feedback && !feedback.hidden) {
					xlvoVoter.validateNewUIForm(form);
				}
			});

		var selector = '#xlvo_voter_player .xlvo-new-ui .xlvo-free-input form, '
			+ '#xlvo_voter_player .xlvo-new-ui .xlvo-answer-form, '
			+ '#xlvo_voter_player .xlvo-new-ui .xlvo-number-range-form, '
			+ '#xlvo_voter_player .xlvo-new-ui .xlvo-priorities form, '
			+ '#xlvo_voter_player .xlvo-new-ui .xlvo-correct-order form';

		$(document).off('submit.xlvoNewUI', selector).on('submit.xlvoNewUI', selector, function (event) {
			event.preventDefault();

			var form = this;
			if (form.classList.contains('is-locked')) {
				return;
			}
			if (!xlvoVoter.validateNewUIForm(form)) {
				xlvoVoter.shakeNewUIForm(form);
				return;
			}
			var submitter = event.originalEvent && event.originalEvent.submitter;
			var formData = new FormData(form);
			var buttons = $('input[type="submit"], button[type="submit"]', form);

			if (submitter && submitter.name) {
				formData.append(submitter.name, submitter.value);
			} else {
				formData.append('cmd[submit]', 'submit');
			}
			formData.append('xlvo_new_ui_async', '1');

			buttons.prop('disabled', true);
			form.setAttribute('aria-busy', 'true');
			var submit_button = form.querySelector('.xlvo-submit-btn');
			var submit_label = submit_button ? submit_button.textContent : '';
			if (submit_button && xlvoVoter.config.lng && xlvoVoter.config.lng.voter_submitting) {
				submit_button.textContent = xlvoVoter.config.lng.voter_submitting;
			}
			var restore = function () {
				buttons.prop('disabled', false);
				form.removeAttribute('aria-busy');
				if (submit_button) {
					submit_button.textContent = submit_label;
				}
			};

			$.ajax({
				url: form.action,
				method: 'POST',
				data: formData,
				contentType: false,
				processData: false
			}).done(function () {
				xlvoVoter.replaceHTML(function () {
					xlvoVoter.focusAfterSubmit();
				}).fail(restore);
			}).fail(restore);
		});
	},
	loadVotingData: function () {
		$.get(xlvoVoter.config.base_url, {cmd: 'getVotingData'})
			.done(function (data) {
				xlvoVoter.log(data);

				if (data.redirect) {
					window.location.href = data.redirect;
					return;
				}

				//kill timer if running
				if (xlvoVoter.interval) {
					clearInterval(xlvoVoter.interval);
					xlvoVoter.interval = null;
				}

				if (data.nickname) {
					$('.xlvo-nickname').text(data.nickname).show();
				}

				if (data.online_voters) {
					$('#xlvo-attendees').html(data.online_voters);
				}

				var voting_has_changed = (xlvoVoter.player.active_voting_id !== data.active_voting_id), // Voting has changed

					status_has_changed = (xlvoVoter.player.status !== data.status), // Status of player has changed
					forced_update = (xlvoVoter.counter > xlvoVoter.forced_update), // forced update
					frozen_changed = (xlvoVoter.player.frozen !== data.frozen), // frozen status has changed
					show_results_changed = (xlvoVoter.player.show_results !== data.show_results), // Show Results has changed
					show_correct_order_changed = (xlvoVoter.player.show_correct_order !== data.show_correct_order); // Show Correct Order has changed


				// Only announce a voting once it is actually open: while it is frozen the voter
				// is shown the "not yet active" screen, and both messages together contradict each other.
				if (!data.frozen && xlvoVoter.notified_voting_id !== data.active_voting_id) {
					if (xlvoVoter.notified_voting_id !== null) {
						xlvoVoter.showNotification(xlvoVoter.config.lng.new_voting, xlvoVoter.config.lng.new_voting_message);
					}
					xlvoVoter.notified_voting_id = data.active_voting_id;
				}

				if (status_has_changed) {
					if (data.status === 2 && data.is_challenge) {
						$('.xlvo-nickname').removeClass('disabled');
					} else {
						$('.xlvo-nickname').addClass('disabled');
					}
				}

				xlvoVoter.player = data;
				// A new question or a new state replaces the whole screen: the title gets the focus so screen readers read it.
				var focus_title = voting_has_changed || status_has_changed || frozen_changed;
				if (status_has_changed || voting_has_changed || forced_update || frozen_changed || show_correct_order_changed) {
					xlvoVoter.log("Replace HTML & Handle Countdown");

					xlvoVoter.log("status_has_changed:" + status_has_changed);
					xlvoVoter.log("voting_has_changed:" + voting_has_changed);
					xlvoVoter.log("forced_update:" + forced_update);
					xlvoVoter.log("frozen_changed:" + frozen_changed);
					xlvoVoter.log("show_results_changed:" + show_results_changed);
					xlvoVoter.log("show_correct_order_changed:" + show_correct_order_changed);

					xlvoVoter.replaceHTML(function () {
						if (focus_title) {
							xlvoVoter.focusTitle();
						}
						xlvoVoter.handleCountdown();
					});
				} else {
					xlvoVoter.log("handleCountdown");
					xlvoVoter.handleCountdown();
				}
				xlvoVoter.log("Set TimeOut");
				xlvoVoter.timeout = setTimeout(xlvoVoter.loadVotingData, xlvoVoter.config.delay);
				xlvoVoter.counter++;
			}).fail(function () {
			xlvoVoter.timeout = setTimeout(xlvoVoter.loadVotingData, xlvoVoter.config.delay);

		});
	},
	replaceHTML: function (success) {
		xlvoVoter.log('replace');
		success = success ? success : function () {
		};
		return $.get(xlvoVoter.config.base_url, {cmd: 'getHTML'}).done(function (data) {
			if (xlvoVoter.data !== data) { // Only change html if changed (Try prevent blinking images) (Not work because countdown text and/or token links)

				xlvoVoter.log(data);

				xlvoVoter.player_element.replaceWith('<div id="xlvo_voter_player">' + data + '</div>');
				if (xlvoVoter.config.use_mathjax) {
					il.Util.renderMathJax([document.getElementById('xlvo_voter_player')]);
				}
				xlvoVoter.counter = 0;
				xlvoVoter.player_element = $('#xlvo_voter_player');
				xlvoVoter.fitTextareas(xlvoVoter.player_element);
				xlvoVoter.updateMoveButtons(xlvoVoter.player_element.find('#lvo_bar_movable'));
				xlvoVoter.countdown_element = $('#xlvo_countdown');
				xlvoVoter.updatePageTitle();
			}
			success();
		});
	},
	/**
	 * The page title follows the screen (question, waiting, results), so it says where the voter is.
	 */
	updatePageTitle: function () {
		if (!xlvoVoter.base_title) {
			xlvoVoter.base_title = document.title || 'LiveVoting';
		}
		var heading = $.trim(xlvoVoter.player_element.find('h1').first().text());
		document.title = heading ? heading + ' – ' + xlvoVoter.base_title : xlvoVoter.base_title;
	},
	/**
	 * Writes a message into the persistent status region, which is not replaced with the screen.
	 */
	announce: function (text) {
		var region = document.getElementById('xlvo_sr_status');
		if (!region || !text) {
			return;
		}
		region.textContent = '';
		window.setTimeout(function () {
			region.textContent = text;
		}, 100);
	},
	feedbackText: function () {
		return $('#xlvo_voter_player').find('.xlvo-challenge-result, .xlvo-own-place').map(function () {
			return this.textContent.trim();
		}).get().filter(Boolean).map(function (text) {
			// "+7 PTS." already ends a sentence: do not add a second full stop.
			return /[.!?]$/.test(text) ? text : text + '.';
		}).join(' ');
	},
	focusTitle: function () {
		var title = document.querySelector('#xlvo_voter_player h1');
		if (title) {
			title.focus();
		}
		xlvoVoter.announce(xlvoVoter.feedbackText());
	},
	focusAfterSubmit: function () {
		var change_button = document.querySelector('#xlvo_voter_player .xlvo-change-answer-btn:not([disabled])');
		var target = change_button || document.querySelector('#xlvo_voter_player h1');
		if (target) {
			target.focus();
		}
		var feedback = xlvoVoter.feedbackText();
		xlvoVoter.announce(feedback !== '' ? feedback : xlvoVoter.config.lng.voter_submitted);
	},
	handleCountdown: function () {
		if (xlvoVoter.player.has_countdown) {
			xlvoVoter.log('has countdown: ' + (xlvoVoter.player.has_countdown ? 'yes, ' + xlvoVoter.player.countdown : 'no'));
			xlvoVoter.countdown_element.removeClass();
			xlvoVoter.countdown_element.text(xlvoVoter.player.countdown.toString() + ' ' + xlvoVoter.config.lng.player_seconds);
			xlvoVoter.countdown_element.show();
			xlvoVoter.countdown_element.addClass('label label-cd-' + xlvoVoter.player.countdown_classname);
			xlvoVoter.interval = setInterval(xlvoVoter.countDown, 1000);

		} else {
			xlvoVoter.countdown_element.removeClass();
			xlvoVoter.countdown_element.hide();
		}
	},
	countDown: function () {
		if (xlvoVoter.player.has_countdown) {
			xlvoVoter.player.countdown--;
			if (xlvoVoter.player.countdown > 0) {
				xlvoVoter.countdown_element.text((xlvoVoter.player.countdown).toString() + ' ' + xlvoVoter.config.lng.player_seconds);

				if (xlvoVoter.player.countdown === 10 || xlvoVoter.player.countdown === 5) {
					$('[aria-live="assertive"]').text(xlvoVoter.player.countdown.toString() + ' ' + xlvoVoter.config.lng.seconds_left);
				}
			} else if (xlvoVoter.player.countdown === 0) {
				xlvoVoter.countdown_element.text('0 ' + xlvoVoter.config.lng.player_seconds);
				// Votes after the end are not counted, so the form must not look as if it still accepted them.
				$('#xlvo_voter_player .xlvo-submit-btn').prop('disabled', true);
				$('[aria-live="assertive"]').text(xlvoVoter.config.lng.voter_time_up);
			}
		}
	},

	/**
	 * @param data
	 */
	log: function (data) {
		if (xlvoVoter.config.debug) {
			console.log(data);
		}
	},
	debug: function () {
		this.config.debug = true;
	},

	stop: function () {
		this.config.debug = false;
	},

	playNotificationSound: function() {
		const audio = new Audio("Customizing/global/plugins/Services/Repository/RepositoryObject/LiveVoting/templates/media/notification.ogg");
		audio.volume = 0.3;
		audio.play();
	},

	showNotification: function(title, message) {
		xlvoVoter.playNotificationSound();

		const container = document.getElementById('notificationContainer');
		const notificationId = `notification-${++this.notificationCounter}`;

		const notification = document.createElement('div');
		notification.className = `notification`;
		notification.id = notificationId;

		notification.innerHTML = `
					<div class="notification-content">
						<div class="notification-title">${title}</div>
						<div class="notification-message">${message}</div>
					</div>
					<button type="button" class="notification-close" onclick="xlvoVoter.closeNotification('${notificationId}')"><span aria-hidden="true">×</span></button>
				`;
		notification.querySelector('.notification-close').setAttribute('aria-label', xlvoVoter.config.lng.voter_close_notification || 'Close');

		container.appendChild(notification);
		// The toast is not focused, so its text is read through the status region.
		xlvoVoter.announce(title + '. ' + message);
		xlvoVoter.watchNotificationOverlap();

		setTimeout(() => {
			if (document.getElementById(notificationId)) {
				xlvoVoter.closeNotification(notificationId);
			}
		}, 4500);
	},

	/**
	 * A toast must not hide the focused element (e.g. the submit button): it closes as soon as the focus lands under it.
	 */
	watchNotificationOverlap: function () {
		if (xlvoVoter.notification_overlap_bound) {
			return;
		}
		xlvoVoter.notification_overlap_bound = true;
		document.addEventListener('focusin', function (event) {
			var target = event.target.getBoundingClientRect();
			$('#notificationContainer .notification').each(function () {
				var box = this.getBoundingClientRect();
				var overlaps = target.left < box.right && target.right > box.left && target.top < box.bottom && target.bottom > box.top;
				if (overlaps && !this.contains(event.target)) {
					xlvoVoter.closeNotification(this.id);
				}
			});
		});
	},

	closeNotification: function(notificationId) {
		const notification = document.getElementById(notificationId);
		if (notification) {
			notification.classList.add('fade-out');
			setTimeout(() => {
				if (notification.parentNode) {
					notification.parentNode.removeChild(notification);
				}
			}, 400);
		}
	}
};
