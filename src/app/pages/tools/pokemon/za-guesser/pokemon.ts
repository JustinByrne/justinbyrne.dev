import { ChangeDetectorRef, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { CLUES, POKEMON } from './pokemon.data';

const COLOURS = ['#0b7d68', '#c6ff3a', '#10485a', '#2fe6d0'];
const normalise = (s: string) =>
    s.toLowerCase().normalize('NFD').replace(/♀/g, 'f').replace(/♂/g, 'm').replace(/[^a-z0-9]/g, '');
const point = (deg: number) =>
    `${98 * Math.sin((deg * Math.PI) / 180)} ${-98 * Math.cos((deg * Math.PI) / 180)}`;

@Component({
    selector: 'app-za-guesser',
    templateUrl: './pokemon.html',
    styleUrl: './pokemon.css',
    host: { '(document:keydown.enter)': 'focusGuess($event)' },
})
export class ZaGuesser {
    private wheel = viewChild<ElementRef<SVGElement>>('wheel');
    private box = viewChild<ElementRef<HTMLInputElement>>('box');
    private changes = inject(ChangeDetectorRef);
    private popup = viewChild.required<ElementRef<HTMLDialogElement>>('popup');

    readonly total = CLUES.length;
    readonly duo = signal(false);
    readonly phase = signal<'pick' | 'play' | 'done'>('play');
    readonly secret = signal(this.random());
    readonly remaining = signal(CLUES.map((_, i) => i));
    readonly revealed = signal<{ label: string; value: string }[]>([]);
    readonly guesses = signal<{ name: string; correct: boolean }[]>([]);
    readonly query = signal('');
    readonly message = signal('');
    readonly heading = signal('');
    readonly spinning = signal(false);
    readonly showSuggestions = signal(false);
    readonly active = signal(-1);

    readonly suggestions = computed(() => {
        const q = normalise(this.query());
        if (!q || !this.showSuggestions()) return [];
        const starts = (name: string) => Number(normalise(name).startsWith(q));
        const matches = POKEMON.map((p) => p[0])
            .filter((name) => normalise(name).includes(q))
            .sort((a, b) => starts(b) - starts(a))
            .slice(0, 4);
        // Nothing left to suggest once the full name is typed, so don't cover the Guess button.
        return matches.length === 1 && normalise(matches[0]) === q ? [] : matches;
    });

    readonly slices = computed(() => {
        const items = this.remaining();
        const size = 360 / items.length;
        return items.map((clue, i) => {
            const colour = items.length % 4 === 1 && i === items.length - 1 && i > 0 ? 1 : i % 4;
            return {
                label: CLUES[clue],
                path: `M0 0L${point(i * size)}A98 98 0 ${size > 180 ? 1 : 0} 1 ${point((i + 1) * size)}Z`,
                rotate: `rotate(${(i + 0.5) * size - 90})`,
                fill: COLOURS[colour],
                text: colour % 2 ? '#0d2b2a' : '#fff',
            };
        });
    });

    private slug = computed(() =>
        this.secret()[0]
            .normalize('NFD')
            .replace(/[\u0300-\u036f.'’:]/g, '')
            .toLowerCase()
            .replace(/ /g, '-'),
    );
    readonly link = computed(() => `https://pokemondb.net/pokedex/${this.slug()}`);
    readonly image = computed(
        () => `https://img.pokemondb.net/sprites/home/normal/${this.slug()}.png`,
    );

    readonly details = computed(() =>
        CLUES.map((label, i) => ({ label, value: this.secret()[i + 1] })),
    );

    constructor() {
        inject(Title).setTitle('Lumiose Mystery Pokémon | JustinByrne.dev');
    }

    newRound(duo = this.duo()) {
        if (this.spinning()) return;
        this.duo.set(duo);
        this.reset(this.random());
        if (duo) this.phase.set('pick');
    }

    type(value: string) {
        this.query.set(value);
        this.active.set(-1);
        this.showSuggestions.set(true);
    }

    focusGuess(event: Event) {
        if (this.phase() !== 'play' || !this.revealed().length) return;
        if (this.popup().nativeElement.open) return;
        // Leave Enter alone where it already does something, such as on a focused button or link.
        if ((event.target as Element).closest('a, button, input')) return;
        event.preventDefault();
        this.box()?.nativeElement.focus();
    }

    navigate(event: KeyboardEvent) {
        const names = this.suggestions();
        if (!names.length || event.isComposing) return;
        const i = this.active();
        if (event.key === 'ArrowDown') this.active.set((i + 1) % names.length);
        else if (event.key === 'ArrowUp') this.active.set(i > 0 ? i - 1 : names.length - 1);
        else if (event.key === 'Escape') this.showSuggestions.set(false);
        else if (event.key === 'Enter' && i >= 0) this.choose(names[i]);
        else return;
        event.preventDefault();
    }

    choose(name: string) {
        this.query.set(name);
        this.active.set(-1);
        this.showSuggestions.set(false);
    }

    submit(event: Event) {
        event.preventDefault();
        const found = POKEMON.find((p) => normalise(p[0]) === normalise(this.query()));
        if (!found) {
            this.message.set('Pick a Pokémon from the suggestions.');
            return;
        }
        if (this.phase() === 'pick') {
            this.reset(found);
            this.message.set('Chosen. Player 2, your turn.');
            return;
        }
        if (this.spinning() || !this.revealed().length) return;

        const correct = found === this.secret();
        this.guesses.update((list) => [...list, { name: found[0], correct }]);
        this.query.set('');
        if (correct) {
            this.finish(`You got it: ${found[0]}!`);
            this.celebrate();
        } else if (!this.remaining().length) {
            this.finish(`Out of clues. It was ${this.secret()[0]}.`);
        } else {
            this.message.set('');
            this.openPopup(`Not ${found[0]}`);
        }
    }

    giveUp() {
        if (!this.spinning()) this.finish(`It was ${this.secret()[0]}.`);
    }

    spinAgain() {
        this.popup().nativeElement.close();
        this.wheel()?.nativeElement.scrollIntoView({ block: 'center' });
        this.spin();
    }

    async spin() {
        const wheel = this.wheel()?.nativeElement;
        const items = this.remaining();
        if (!wheel || this.spinning() || !items.length) return;
        // Drop focus so mobile keyboards don't cover the wheel, and Enter can then jump to the guess box.
        (document.activeElement as HTMLElement | null)?.blur();
        this.spinning.set(true);
        this.message.set('');

        const i = Math.floor(Math.random() * items.length);
        const target = 1800 - ((i + 0.5) * 360) / items.length;
        const animation = wheel.animate(
            [{ transform: 'rotate(0deg)' }, { transform: `rotate(${target}deg)` }],
            {
                duration: this.reducedMotion() ? 0 : 2600,
                easing: 'cubic-bezier(.15,.7,.1,1)',
                fill: 'forwards',
            },
        );
        await animation.finished;

        const clue = items[i];
        this.revealed.update((list) => [
            ...list,
            { label: CLUES[clue], value: this.secret()[clue + 1] },
        ]);
        await new Promise((resolve) => setTimeout(resolve, 900));
        animation.cancel();
        this.remaining.set(items.filter((c) => c !== clue));
        this.spinning.set(false);
    }

    private random() {
        return POKEMON[Math.floor(Math.random() * POKEMON.length)];
    }

    private reducedMotion() {
        return matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    private reset(secret: string[]) {
        this.secret.set(secret);
        this.phase.set('play');
        this.remaining.set(CLUES.map((_, i) => i));
        this.revealed.set([]);
        this.guesses.set([]);
        this.query.set('');
        this.message.set('');
    }

    private finish(heading: string) {
        this.phase.set('done');
        this.message.set(heading);
        this.openPopup(heading);
    }

    private openPopup(heading: string) {
        this.heading.set(heading);
        // Render first so focus lands on a button that belongs to this popup.
        this.changes.detectChanges();
        const popup = this.popup().nativeElement;
        popup.showModal();
        popup.scrollTop = 0;
    }

    private celebrate() {
        const audio = new AudioContext();
        [392, 523, 659, 784].forEach((frequency, i) => {
            const oscillator = audio.createOscillator();
            const gain = audio.createGain();
            const start = audio.currentTime + i * 0.13;
            const length = i === 3 ? 0.6 : 0.12;
            oscillator.type = 'square';
            oscillator.frequency.value = frequency;
            gain.gain.setValueAtTime(0.08, start);
            gain.gain.exponentialRampToValueAtTime(0.001, start + length);
            oscillator.connect(gain).connect(audio.destination);
            oscillator.start(start);
            oscillator.stop(start + length);
        });
        setTimeout(() => audio.close(), 1500);
        if (this.reducedMotion()) return;

        for (let i = 0; i < 120; i++) {
            const piece = document.createElement('i');
            const x = (Math.random() - 0.5) * innerWidth;
            const y = -Math.random() * innerHeight * 0.45;
            piece.style.cssText = `position:fixed;left:50%;top:50%;width:8px;height:14px;pointer-events:none;background:${COLOURS[i % 4]}`;
            this.popup().nativeElement.append(piece);
            piece
                .animate(
                    [
                        { transform: 'none' },
                        { transform: `translate(${x * 0.8}px, ${y}px) rotate(300deg)`, offset: 0.35 },
                        { transform: `translate(${x}px, ${innerHeight * 0.6}px) rotate(900deg)`, opacity: 0 },
                    ],
                    { duration: 1800 + Math.random() * 1200, easing: 'ease-out', fill: 'forwards' },
                )
                .finished.then(() => piece.remove());
        }
    }
}
