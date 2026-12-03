const topics = [
    ['rain', 'Rain & puddles'], ['sky', 'Sky & storms'], ['grass', 'Grass & terrain'],
    ['water', 'Water'], ['wildlife', 'Wildlife'], ['sound', 'Sound'],
];

export function environmentTopics(panel, preferences) {
    if (!panel) return {};
    panel.innerHTML = `<style>
        #environment-topics {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;padding:6px;position:sticky;top:0;background:#f4f3f0;z-index:1}
        #environment-topics button {white-space:normal;padding:3px;min-height:36px;font:inherit}
    </style><div id="environment-topics" role="tablist" aria-label="Environment topics"></div>`;
    const list = panel.querySelector('[role=tablist]');
    const panels = {}, buttons = [];
    function select(id) {
        topics.forEach(([key], i) => {
            panels[key].hidden = key !== id;
            buttons[i].tabIndex = key === id ? 0 : -1;
            buttons[i].setAttribute('aria-selected', String(key === id));
        });
        panel.scrollTop = 0;
    }
    for (const [id, label] of topics) {
        const tab = panel.ownerDocument.createElement('button');
        const view = panels[id] = panel.ownerDocument.createElement('section');
        tab.type = 'button';
        tab.textContent = label;
        tab.id = 'environment-topic-' + id;
        view.id = tab.id + '-panel';
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-controls',view.id);
        view.setAttribute('role','tabpanel');
        view.setAttribute('aria-labelledby',tab.id);
        tab.addEventListener('click', () => {
            select(id);
            try { preferences.set('ui:topic',id); } catch { /* selection still works */ }
        });
        buttons.push(tab);
        list.append(tab);
        panel.append(view);
    }
    list.addEventListener('keydown', event => {
        const i = buttons.indexOf(event.target), n = buttons.length;
        const next = {Home:0, End:n-1, ArrowLeft:(i+n-1)%n, ArrowRight:(i+1)%n}[event.key];
        if (i < 0 || next === undefined) return;
        event.preventDefault();
        buttons[next].click();
        buttons[next].focus();
    });
    const saved = preferences.get('ui:topic','rain');
    select(topics.some(([key]) => key === saved) ? saved : 'rain');
    return panels;
}
