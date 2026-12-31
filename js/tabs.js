/*
 * Section tabs: Budget, Cash flow, Trips and 12-month forecast.
 *
 * Follows the WAI-ARIA tabs pattern: one tab in the Tab order at a time, Left and Right arrows
 * move between tabs, Home and End jump to the first and last, and a tab opens as soon as it
 * gets focus. The open tab is remembered in localStorage, and a link ending in #flow, #trips
 * or #forecast opens that tab.
 *
 * Every tab's content is rendered by js/app.js whether it is showing or not, so switching
 * tabs only shows and hides panels.
 */
(function () {
  var list = document.getElementById('views');
  if (!list) return;
  var tabs = [].slice.call(list.querySelectorAll('[role="tab"]'));
  var STORE_KEY = 'budgetView';

  function panelOf(tab) {
    return document.getElementById(tab.getAttribute('aria-controls'));
  }
  function tabForPanel(id) {
    return tabs.filter(function (t) {
      return t.getAttribute('aria-controls') === id;
    })[0];
  }
  function select(tab, moveFocus) {
    tabs.forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      panelOf(t).hidden = !on;
    });
    if (moveFocus) tab.focus();
    try {
      localStorage.setItem(STORE_KEY, tab.id);
    } catch (e) {
      /* storage can be blocked; the tab still opens */
    }
  }

  list.addEventListener('click', function (e) {
    var tab = e.target.closest('[role="tab"]');
    if (tab) select(tab, false);
  });
  list.addEventListener('keydown', function (e) {
    var i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    var next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(tabs[(next + tabs.length) % tabs.length], true);
  });
  window.addEventListener('hashchange', function () {
    var tab = tabForPanel(location.hash.slice(1));
    if (tab) select(tab, false);
  });

  // Open tab on load: the link's #name first, then the last tab used, then Budget.
  var start = tabForPanel(location.hash.slice(1));
  if (!start) {
    try {
      var saved = document.getElementById(localStorage.getItem(STORE_KEY) || '');
      if (tabs.indexOf(saved) >= 0) start = saved;
    } catch (e) {
      /* no saved tab */
    }
  }
  select(start || tabs[0], false);
})();
