/**
 *
 * @type {{addCategory: xlvoFreeInputCategorize.addCategory}}
 */
var xlvoFreeInputCategorize = {

	/**
	 * dragula object
	 */
	drake: null,

	/**
	 *
	 */
	base_url: '',

	/**
	 * number of requests in flight, avoids simultaneous requests
	 */
	request_pending: 0,

	auto_scroll_interval: null,
	auto_scroll_mouse_y: null,
	auto_scroll_threshold: 80,
	auto_scroll_speed: 25,

	/**
	 * activate to see log entries
	 */
	debug: false,

	/**
	 *  init dragula and event listeners
	 */
	init: function(base_url) {
		this.base_url = base_url;
		this._scroll_parent = this.findScrollParent(document.getElementById('xlvo-display-player'));
		this.initDragula();
		this.initButtons();
		this.initMoveControls();
		this.initialized = true;
		$('div.ilTabsContentOuter').append($('#srag_waiter'));  // necessary for fullscreen mode
		this.log('xlvoFreeInputCategorize initialized');
	},

	/**
	 *
	 */
	initDragula: function () {
		// The player re-renders on every change and runs init again: drop the previous instance first.
		if (this.drake) {
			this.drake.destroy();
		}
		// Classic answers live in 'div.bars' (one wrapper per answer), the new UI ones directly in 'div.xlvo-bars'.
		this.drake = dragula($.find('div.bars, .xlvo-free-text-results div.xlvo-bars'), {
			moves: function (el, source, handle) {
				return $(el).is("div") && !$(handle).closest('button.close, .xlvo-category-move').length;
			},
			accepts: function (el, target, source) {
				return target !== source;
			},
			mirrorContainer: $('div.ilTabsContentOuter')[0]     // necessary for fullscreen mode
		})
			.on('drag', function (el) {
				xlvoFreeInputCategorize.startAutoScroll();
				xlvoFreeInputCategorize.recalculatePlayerHeight();
			}).on('drop', function (el, target, source) {
				xlvoFreeInputCategorize.stopAutoScroll();
				var vote = $(el).is('div.xlvo-vote-free-input') ? el : $(el).find('div.xlvo-vote-free-input')[0];
				var category_id = $(target).closest('[data-category-id]').attr('data-category-id');
				xlvoFreeInputCategorize.changeCategory(vote.getAttribute('data-vote-id'), category_id === undefined ? 'undefined' : category_id);
				$(vote).find('select.xlvo-category-select').val(category_id === undefined ? '0' : category_id);
				xlvoFreeInputCategorize.recalculatePlayerHeight();
			}).on('dragend', function () {
				xlvoFreeInputCategorize.stopAutoScroll();
			});

	},

	_autoScrollMouseHandler: null,
	_scroll_parent: null,

	findScrollParent: function (el) {
		var p = el ? el.parentElement : null;
		while (p && p !== document.documentElement) {
			var style = window.getComputedStyle(p);
			var oy = style.overflowY;
			if ((oy === 'scroll' || oy === 'auto') && p.scrollHeight > p.clientHeight) {
				return p;
			}
			p = p.parentElement;
		}
		return null;
	},

	startAutoScroll: function () {
		this.stopAutoScroll();
		this._autoScrollMouseHandler = function (event) {
			xlvoFreeInputCategorize.auto_scroll_mouse_y = event.clientY;
		};
		document.addEventListener('mousemove', this._autoScrollMouseHandler, true);
		this.auto_scroll_interval = window.setInterval(function () {
			xlvoFreeInputCategorize.autoScroll();
		}, 16);
	},

	stopAutoScroll: function () {
		if (this._autoScrollMouseHandler) {
			document.removeEventListener('mousemove', this._autoScrollMouseHandler, true);
			this._autoScrollMouseHandler = null;
		}
		if (this.auto_scroll_interval !== null) {
			window.clearInterval(this.auto_scroll_interval);
			this.auto_scroll_interval = null;
		}
	},

	autoScroll: function () {
		if (this.auto_scroll_mouse_y === null) {
			return;
		}

		var scroll_container = $('.xlvo-fullscreen:visible')[0];
		var top = 0;
		var bottom = window.innerHeight;

		if (scroll_container) {
			var rect = scroll_container.getBoundingClientRect();
			top = rect.top;
			bottom = rect.bottom;
		}

		var delta = 0;
		if (this.auto_scroll_mouse_y < top + this.auto_scroll_threshold) {
			delta = -this.auto_scroll_speed;
		} else if (this.auto_scroll_mouse_y > bottom - this.auto_scroll_threshold) {
			delta = this.auto_scroll_speed;
		}

		if (delta !== 0) {
			if (scroll_container) {
				scroll_container.scrollTop += delta;
			} else if (this._scroll_parent) {
				this._scroll_parent.scrollTop += delta;
			} else {
				window.scrollBy(0, delta);
			}
		}
	},

	/**
	 *
	 */
	initButtons: function() {
		$('input.category_input:last').on("keypress", function(e) {
			if (e.which == 13) {	// enter
				xlvoFreeInputCategorize.addCategory();
			}
		});

		$('button.category_button:last').on("click", xlvoFreeInputCategorize.addCategory);

		$('input.answer_input:last').on("keypress", function(e) {
			if (e.which == 13) {	// enter
				xlvoFreeInputCategorize.addAnswer();
			}
		});

		$('button.answer_button:last').on("click", xlvoFreeInputCategorize.addAnswer);
	},

	/**
	 *
	 */
	addCategory: function() {
		if (xlvoFreeInputCategorize.isRequestPending()) {
			this.log('Request Pending');
			return;
		}

		xlvoFreeInputCategorize.startRequest();

		$.post(xlvoPlayer.config.base_url + '&cmd=apiCall', {
			call: 'add_category',
			title: $('#category_input').val()
		}).done(function (data) {
			var title = xlvoFreeInputCategorize.escape($('#category_input').val());
			var remove_label = xlvoFreeInputCategorize.escape(xlvoFreeInputCategorize.txt('categorize_remove', 'Remove %s').replace('%s', $('#category_input').val()));
			// append category, with the same structure the server renders
			$('div#categories').append(
				'<div id="category_id_' + data.category_id + '" class="col-md-4" data-category-id="' + data.category_id + '">' +
					'<button type="button" class="close" aria-label="' + remove_label + '" onClick="xlvoFreeInputCategorize.removeCategory($(this).parent());">' +
						'<span aria-hidden="true">&times;</span>' +
					'</button>' +
					'<fieldset class="well xlvo-category category_dropzone" data-category-id="' + data.category_id + '">' +
						'<legend>' + title + '</legend>' +
						(xlvoFreeInputCategorize.isNewUI()
							? '<div id="bars_' + data.category_id + '" class="xlvo-bars"></div>'
							: '<br>' +
							'<div id="bars_' + data.category_id + '" class="bars">' +
								'<div class="col-md-4"></div>' +
							'</div>') +
					'</fieldset>' +
				'</div>'
			);

			// add new container to dragula
			xlvoFreeInputCategorize.drake.containers.push($('#bars_' + data.category_id)[0]);

			// flush input
			$('#category_input').val('');
			xlvoFreeInputCategorize.initMoveControls();

			// recalculate height of player
			xlvoFreeInputCategorize.recalculatePlayerHeight();
		}).always(function(){
			xlvoFreeInputCategorize.endRequest();
		});

	},

	/**
	 *
	 * @param category
	 */
	removeCategory: function(category) {
		if (xlvoFreeInputCategorize.isRequestPending()) {
			this.log('Request Pending');
			return;
		}

		xlvoFreeInputCategorize.startRequest();

		category_id = $(category).attr('data-category-id');
		$.post(xlvoPlayer.config.base_url + '&cmd=apiCall', {
			call: 'remove_category',
			category_id: category_id
		}).done(function (data) {
			// $(category).find('div.col-md-4').each(function(key, element) {
			// 	console.log(element);
			// 	$('div.bars:last')[0].append(element);
			// });
			category.remove();
			xlvoFreeInputCategorize.initMoveControls();
			// recalculate height of player
			xlvoFreeInputCategorize.recalculatePlayerHeight();
		}).always(function(){
			xlvoFreeInputCategorize.endRequest();
		});

	},

	/**
	 *
	 */
	addAnswer: function() {
		if (xlvoFreeInputCategorize.isRequestPending()) {
			this.log('Request Pending');
			return;
		}

		xlvoFreeInputCategorize.startRequest();
		$.post(xlvoPlayer.config.base_url + '&cmd=apiCall', {
			call: 'add_vote',
			input: $('#answer_input').val()
		}).done(function (data) {
			var remove_label = xlvoFreeInputCategorize.escape(xlvoFreeInputCategorize.txt('categorize_remove', 'Remove %s').replace('%s', $('#answer_input').val()));
			var answer = '<div id="vote_id_' + data.vote_id + '" class="xlvo-vote-free-input" data-vote-id="' + data.vote_id + '">' +
					'<button type="button" class="close" aria-label="' + remove_label + '" onClick="xlvoFreeInputCategorize.removeAnswer(this)">' +
						'<span aria-hidden="true">&times;</span>' +
					'</button>' +
					'<div class="well well-sm">' +
						'<span>' + xlvoFreeInputCategorize.escape($('#answer_input').val()) + '</span>' +
						'<span class="label label-primary pull-right"></span>' +
					'</div>' +
				'</div>';
			// append answer to the uncategorised list
			if (xlvoFreeInputCategorize.isNewUI()) {
				$('#answers div.xlvo-bars').first().append(answer);
			} else {
				$('#answers div#bars').first().append('<div class="col-md-12">' + answer + '</div>');
			}

			// flush input
			$('#answer_input').val('');
			xlvoFreeInputCategorize.initMoveControls();

			// recalculate height of player
			xlvoFreeInputCategorize.recalculatePlayerHeight();
		}).always(function(){
			xlvoFreeInputCategorize.endRequest();
		});

	},

	/**
	 * @param element the clicked remove button, or an element wrapping the answer
	 */
	removeAnswer: function(element) {
		if (xlvoFreeInputCategorize.isRequestPending()) {
			this.log('Request Pending');
			return;
		}

		var vote = $(element).closest('div.xlvo-vote-free-input');
		if (!vote.length) {
			vote = $(element).find('div.xlvo-vote-free-input').first();
		}
		if (!vote.length) {
			return;
		}
		// Classic answers sit in a column wrapper of their own; new UI answers are direct children of the list.
		var item = vote.parent().is('[class*="col-md-"]') ? vote.parent() : vote;

		xlvoFreeInputCategorize.startRequest();

		$.post(xlvoPlayer.config.base_url + '&cmd=apiCall', {
			call: 'remove_vote',
			vote_id: vote.attr('data-vote-id')
		}).done(function (data) {
			if (xlvoFreeInputCategorize.isNewUI()) {
				item.fadeOut(150, function () {
					item.remove();
				});
				return;
			}
			item.remove();

			// recalculate height of player
			xlvoFreeInputCategorize.recalculatePlayerHeight();
		}).always(function(){
			xlvoFreeInputCategorize.endRequest();
		});
	},

	/**
	 * Dragging is not the only way: every answer gets a category select and a move button, so it can be
	 * categorised with the keyboard or a screen reader. A button confirms the move because a select changes
	 * its value on every arrow key.
	 */
	initMoveControls: function () {
		var self = xlvoFreeInputCategorize;
		var categories = [{id: '0', title: self.txt('categorize_uncategorized', 'Not categorized')}];
		$('.xlvo-free-text-results #categories > div[data-category-id]').each(function () {
			categories.push({
				id: String($(this).attr('data-category-id')),
				title: $.trim($(this).find('legend').first().text())
			});
		});

		$('.xlvo-free-text-results .xlvo-vote-free-input').each(function () {
			var vote = $(this);
			var vote_id = vote.attr('data-vote-id');
			var answer = self.answerText(vote);
			var controls = vote.children('.xlvo-category-move');

			if (!controls.length) {
				controls = $('<div class="xlvo-category-move"></div>');
				$('<select class="form-control input-sm xlvo-category-select"></select>')
					.attr('id', 'xlvo_category_select_' + vote_id)
					.attr('aria-label', self.txt('categorize_category_of', 'Category for %s').replace('%s', answer))
					.appendTo(controls);
				$('<button type="button" class="btn btn-default btn-sm xlvo-category-move-btn"></button>')
					.attr('id', 'xlvo_category_move_' + vote_id)
					.attr('aria-label', self.txt('categorize_move_label', 'Move %s').replace('%s', answer))
					.text(self.txt('categorize_move', 'Move'))
					.appendTo(controls);
				vote.append(controls);
			}

			var select = controls.find('select');
			select.empty();
			$.each(categories, function (i, category) {
				$('<option></option>').val(category.id).text(category.title).appendTo(select);
			});
			select.val(self.currentCategory(vote));
		});

		$(document).off('click.xlvoCategorize').on('click.xlvoCategorize', '.xlvo-category-move-btn', function () {
			self.moveToCategory($(this).closest('.xlvo-vote-free-input'));
		});
	},

	answerText: function (vote) {
		return $.trim(vote.find('.well span').not('.label').first().text());
	},

	currentCategory: function (vote) {
		return String(vote.closest('#categories > div[data-category-id]').attr('data-category-id') || '0');
	},

	/**
	 * @param vote jQuery answer element
	 */
	moveToCategory: function (vote) {
		var self = xlvoFreeInputCategorize;
		var select = vote.find('select.xlvo-category-select');
		var category_id = String(select.val());
		var target = (category_id === '0')
			? $('.xlvo-free-text-results #answers .xlvo-bars').first()
			: $('.xlvo-free-text-results #categories > div[data-category-id="' + category_id + '"] .xlvo-bars').first();

		if (!target.length || category_id === self.currentCategory(vote)) {
			return;
		}

		var button = vote.find('.xlvo-category-move-btn')[0];
		target.append(vote);
		self.changeCategory(vote.attr('data-vote-id'), category_id === '0' ? 'undefined' : category_id);
		// Moving the answer drops the focus: put it back on the same button.
		button.focus();
		self.announce(self.txt('categorize_moved', '%1$s moved to %2$s')
			.replace('%1$s', self.answerText(vote))
			.replace('%2$s', select.find('option:selected').text()));
	},

	announce: function (text) {
		var region = $('#xlvo_categorize_status');
		if (!region.length) {
			region = $('<div id="xlvo_categorize_status" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>').appendTo('body');
		}
		region.text('');
		window.setTimeout(function () {
			region.text(text);
		}, 100);
	},

	txt: function (key, fallback) {
		var lng = (window.xlvoPlayer && xlvoPlayer.config && xlvoPlayer.config.lng) || {};
		return lng[key] || fallback;
	},

	/**
	 * @param vote_id int
	 * @param category_id int
 	 */
	changeCategory: function(vote_id, category_id) {
		// Never skipped: the answer has already been dropped in its new place.
		xlvoFreeInputCategorize.startRequest();

		$.post(xlvoPlayer.config.base_url + '&cmd=apiCall', {
			call: 'change_category',
			vote_id: vote_id,
			category_id: (category_id === 'undefined') ? 0 : category_id
		}).done(function (data) {

		}).always(function(){
			xlvoFreeInputCategorize.endRequest();
		});
	},

	/**
	 * called in addCategory and addAnswer
	 */
	recalculatePlayerHeight: function () {
		// The new UI lays out without floats, so the player sizes itself; a fixed height would go stale on the next change.
		if (xlvoFreeInputCategorize.isNewUI()) {
			$('#xlvo-display-player').css('height', '');
			return;
		}
		var player_children = $('#xlvo-display-player').children();
		$('#xlvo-display-player').css('height', player_children.css('height'));
	},

	isNewUI: function () {
		return $('.xlvo-new-free-text-results').length > 0;
	},

	escape: function (text) {
		return $('<div>').text(text).html();
	},

	// The new UI updates the list in place, so a full-screen spinner for these short requests only makes it flicker.
	startRequest: function () {
		if (!xlvoFreeInputCategorize.isNewUI()) {
			il.waiter.show();
		}
		xlvoFreeInputCategorize.request_pending++;
	},
	endRequest: function () {
		xlvoFreeInputCategorize.request_pending = Math.max(0, xlvoFreeInputCategorize.request_pending - 1);
		if (!xlvoFreeInputCategorize.isNewUI() && !xlvoFreeInputCategorize.isRequestPending()) {
			il.waiter.hide();
		}
	},
	isRequestPending: function () {
		return xlvoFreeInputCategorize.request_pending > 0;
	},

	/**
	 * The player must not be re-rendered while an answer is dragged or its new category is still being saved.
	 */
	isBusy: function () {
		return (xlvoFreeInputCategorize.drake !== null && xlvoFreeInputCategorize.drake.dragging)
			|| xlvoFreeInputCategorize.isRequestPending();
	},

	/**
	 * @param data
	 */
	log: function (data) {
		if (this.debug) {
			console.log(data);
		}
	},
	debug: function () {
		this.debug = true;
	},
	stop: function () {
		this.debug = false;
	}
};
