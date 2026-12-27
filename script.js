// Định nghĩa giá trị và chất bài theo luật Tiến Lên Miền Nam
// Chất: Bích (0) < Chuồn (1) < Rô (2) < Cơ (3)
const SUITS = ['♠', '♣', '♦', '♥'];
// Giá trị: 3(0) .. 10(7), J(8), Q(9), K(10), A(11), 2(12)
const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

const PLAYER_NAMES = ['Bạn', 'Bot 1', 'Bot 2', 'Bot 3'];

let players = [[], [], [], []]; // 4 người chơi
let selectedIndices = new Set();
let currentTurn = 0;
let lastPlay = null; // { player, cards, combo }
let passedPlayers = new Set();
let isFirstTurnOfGame = true;
let gameActive = false;
let botTimer = null;

// DOM Elements
const statusEl = document.getElementById('status-message');
const playedByEl = document.getElementById('played-by');
const tableCardsEl = document.getElementById('table-cards');
const btnNewGame = document.getElementById('btn-new-game');
const btnPlay = document.getElementById('btn-play');
const btnPass = document.getElementById('btn-pass');
const btnSort = document.getElementById('btn-sort');
const btnHint = document.getElementById('btn-hint');

// Gắn sự kiện nút bấm
btnNewGame.addEventListener('click', startNewGame);
btnPlay.addEventListener('click', onHumanPlay);
btnPass.addEventListener('click', onHumanPass);
btnSort.addEventListener('click', () => {
    sortHand(players[0]);
    selectedIndices.clear();
    renderAll();
});
btnHint.addEventListener('click', onHint);

// Tạo và xáo bộ bài 52 lá (Fisher-Yates)
function createDeck() {
    const deck = [];
    for (let rank = 0; rank < 13; rank++) {
        for (let suit = 0; suit < 4; suit++) {
            deck.push({ rank, suit, power: rank * 4 + suit });
        }
    }
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

function sortHand(hand) {
    hand.sort((a, b) => a.power - b.power);
}

// Bắt đầu ván mới
function startNewGame() {
    if (botTimer) clearTimeout(botTimer);

    const deck = createDeck();
    players = [[], [], [], []];
    for (let i = 0; i < 52; i++) {
        players[i % 4].push(deck[i]);
    }
    players.forEach(sortHand);

    selectedIndices.clear();
    lastPlay = null;
    passedPlayers.clear();
    isFirstTurnOfGame = true;
    gameActive = true;

    // Ai giữ 3 Bích đi trước
    currentTurn = players.findIndex(hand => hand.some(c => c.rank === 0 && c.suit === 0));
    if (currentTurn === -1) currentTurn = 0;

    setStatus(`Ván mới bắt đầu! ${PLAYER_NAMES[currentTurn]} có 3♠ đi trước.`);
    renderAll();

    if (currentTurn !== 0) {
        scheduleBotTurn();
    }
}

// Phân tích bộ bài hợp lệ
function analyzeCombo(cards) {
    if (!cards || cards.length === 0) return null;
    const sorted = [...cards].sort((a, b) => a.power - b.power);
    const len = sorted.length;
    const high = sorted[len - 1];

    // 1. Rác (Single)
    if (len === 1) {
        return { type: 'single', length: 1, high };
    }

    // 2. Đôi (Pair)
    if (len === 2 && sorted[0].rank === sorted[1].rank) {
        return { type: 'pair', length: 2, high };
    }

    // 3. Sám cô (Triple)
    if (len === 3 && sorted[0].rank === sorted[2].rank) {
        return { type: 'triple', length: 3, high };
    }

    // 4. Tứ quý (Four of a kind)
    if (len === 4 && sorted[0].rank === sorted[3].rank) {
        return { type: 'four_of_a_kind', length: 4, high };
    }

    // 5. Sảnh (Straight - tối thiểu 3 lá, không chứa 2)
    if (len >= 3 && sorted.every(c => c.rank < 12)) {
        let isStraight = true;
        for (let i = 1; i < len; i++) {
            if (sorted[i].rank !== sorted[i - 1].rank + 1) {
                isStraight = false;
                break;
            }
        }
        if (isStraight) {
            return { type: 'straight', length: len, high };
        }
    }

    // 6. Đôi thông (3 hoặc 4 đôi liên tiếp, không chứa 2)
    if (len >= 6 && len % 2 === 0 && sorted.every(c => c.rank < 12)) {
        let isConsecutivePairs = true;
        for (let i = 0; i < len; i += 2) {
            if (sorted[i].rank !== sorted[i + 1].rank) {
                isConsecutivePairs = false;
                break;
            }
            if (i >= 2 && sorted[i].rank !== sorted[i - 2].rank + 1) {
                isConsecutivePairs = false;
                break;
            }
        }
        if (isConsecutivePairs) {
            return { type: 'consecutive_pairs', length: len, pairs: len / 2, high };
        }
    }

    return null;
}

// Kiểm tra bộ bài mới có chặn được bộ bài trên bàn không
function canBeat(newCombo, prevCombo) {
    if (!newCombo) return false;
    if (!prevCombo) return true;

    // Chặt Heo (2)
    if (prevCombo.type === 'single' && prevCombo.high.rank === 12) {
        if (newCombo.type === 'four_of_a_kind') return true;
        if (newCombo.type === 'consecutive_pairs' && newCombo.pairs >= 3) return true;
    }

    // Chặt Đôi Heo
    if (prevCombo.type === 'pair' && prevCombo.high.rank === 12) {
        if (newCombo.type === 'four_of_a_kind') return true;
        if (newCombo.type === 'consecutive_pairs' && newCombo.pairs >= 4) return true;
    }

    // Tứ quý chặt 3 đôi thông
    if (prevCombo.type === 'consecutive_pairs' && prevCombo.pairs === 3) {
        if (newCombo.type === 'four_of_a_kind') return true;
    }

    // 4 đôi thông chặt Tứ quý
    if (prevCombo.type === 'four_of_a_kind') {
        if (newCombo.type === 'consecutive_pairs' && newCombo.pairs >= 4) return true;
    }

    // Đè cùng loại, cùng độ dài
    if (newCombo.type === prevCombo.type && newCombo.length === prevCombo.length) {
        return newCombo.high.power > prevCombo.high.power;
    }

    return false;
}

// Thực hiện đánh bài
function playCards(playerIdx, cardsToPlay, combo) {
    // Xóa bài khỏi tay người chơi
    const powers = new Set(cardsToPlay.map(c => c.power));
    players[playerIdx] = players[playerIdx].filter(c => !powers.has(c.power));

    lastPlay = { player: playerIdx, cards: [...cardsToPlay].sort((a, b) => a.power - b.power), combo };
    isFirstTurnOfGame = false;

    if (playerIdx === 0) selectedIndices.clear();

    // Kiểm tra thắng cuộc
    if (players[playerIdx].length === 0) {
        gameActive = false;
        setStatus(`🎉 ${PLAYER_NAMES[playerIdx]} đã chiến thắng!`);
        renderAll();
        return;
    }

    advanceTurn();
}

// Bỏ lượt
function passTurn(playerIdx) {
    passedPlayers.add(playerIdx);
    setStatus(`${PLAYER_NAMES[playerIdx]} bỏ lượt.`);
    advanceTurn();
}

// Chuyển lượt tiếp theo
function advanceTurn() {
    let next = (currentTurn + 1) % 4;
    let safety = 0;

    while (passedPlayers.has(next) && safety < 4) {
        next = (next + 1) % 4;
        safety++;
    }

    // Nếu quay lại người đánh gần nhất -> bắt đầu vòng mới
    if (lastPlay && next === lastPlay.player) {
        lastPlay = null;
        passedPlayers.clear();
        setStatus(`Vòng mới! Đến lượt ${PLAYER_NAMES[next]}.`);
    }

    currentTurn = next;
    renderAll();

    if (gameActive && currentTurn !== 0) {
        scheduleBotTurn();
    }
}

// Xử lý người chơi đánh bài
function onHumanPlay() {
    if (!gameActive || currentTurn !== 0) return;

    const chosen = Array.from(selectedIndices).map(idx => players[0][idx]);
    const combo = analyzeCombo(chosen);

    if (!combo) {
        setStatus('Bộ bài không hợp lệ!');
        return;
    }

    if (isFirstTurnOfGame && !chosen.some(c => c.rank === 0 && c.suit === 0)) {
        setStatus('Lượt đầu tiên bắt buộc phải có lá 3♠!');
        return;
    }

    if (lastPlay && !canBeat(combo, lastPlay.combo)) {
        setStatus('Bộ bài này không lớn hơn bài trên bàn!');
        return;
    }

    playCards(0, chosen, combo);
}

// Xử lý người chơi bỏ lượt
function onHumanPass() {
    if (!gameActive || currentTurn !== 0 || !lastPlay) return;
    passTurn(0);
}

// Tìm một nước đi hợp lệ (dùng cho cả Bot và nút Gợi ý)
function findValidMove(hand, prevCombo, mustIncludeThreeSpades) {
    const candidates = [];

    // Tạo rác
    for (let i = 0; i < hand.length; i++) {
        candidates.push([hand[i]]);
    }

    // Gom nhóm theo rank để tìm đôi, sám cô, tứ quý
    const groups = {};
    for (const c of hand) {
        if (!groups[c.rank]) groups[c.rank] = [];
        groups[c.rank].push(c);
    }

    for (const r in groups) {
        const g = groups[r];
        if (g.length >= 2) candidates.push(g.slice(0, 2));
        if (g.length >= 3) candidates.push(g.slice(0, 3));
        if (g.length === 4) candidates.push(g.slice(0, 4));
    }

    // Tìm sảnh
    if (prevCombo && prevCombo.type === 'straight') {
        const neededLen = prevCombo.length;
        const uniqueRanks = Object.keys(groups).map(Number).filter(r => r < 12).sort((a, b) => a - b);
        for (let i = 0; i <= uniqueRanks.length - neededLen; i++) {
            let ok = true;
            for (let j = 1; j < neededLen; j++) {
                if (uniqueRanks[i + j] !== uniqueRanks[i] + j) {
                    ok = false;
                    break;
                }
            }
            if (ok) {
                const seq = [];
                for (let j = 0; j < neededLen; j++) {
                    seq.push(groups[uniqueRanks[i + j]][0]);
                }
                candidates.push(seq);
            }
        }
    }

    // Lọc các nước hợp lệ
    const validMoves = [];
    for (const cards of candidates) {
        if (mustIncludeThreeSpades && !cards.some(c => c.rank === 0 && c.suit === 0)) continue;
        const combo = analyzeCombo(cards);
        if (combo && canBeat(combo, prevCombo)) {
            validMoves.push({ cards, combo });
        }
    }

    if (validMoves.length === 0) return null;

    // Ưu tiên đánh lá nhỏ nhất trước
    validMoves.sort((a, b) => a.combo.high.power - b.combo.high.power);
    return validMoves[0];
}

// Nút Gợi ý cho người chơi
function onHint() {
    if (!gameActive || currentTurn !== 0) return;
    const move = findValidMove(players[0], lastPlay ? lastPlay.combo : null, isFirstTurnOfGame);
    if (!move) {
        setStatus('Không có nước đi hợp lệ. Hãy bấm Bỏ lượt.');
        return;
    }

    selectedIndices.clear();
    const powers = new Set(move.cards.map(c => c.power));
    players[0].forEach((c, idx) => {
        if (powers.has(c.power)) selectedIndices.add(idx);
    });
    renderAll();
}

// Bot tự động đánh bài
function scheduleBotTurn() {
    if (botTimer) clearTimeout(botTimer);
    botTimer = setTimeout(() => {
        if (!gameActive || currentTurn === 0) return;
        const hand = players[currentTurn];
        const move = findValidMove(hand, lastPlay ? lastPlay.combo : null, isFirstTurnOfGame);

        if (move) {
            playCards(currentTurn, move.cards, move.combo);
        } else {
            passTurn(currentTurn);
        }
    }, 900);
}

// Tạo phần tử HTML cho một lá bài
function createCardElement(card, selectable = false, index = -1) {
    const div = document.createElement('div');
    const isRed = card.suit === 2 || card.suit === 3;
    div.className = `card ${isRed ? 'red' : 'black'}`;
    if (selectable && selectedIndices.has(index)) {
        div.classList.add('selected');
    }

    const rankText = RANKS[card.rank];
    const suitText = SUITS[card.suit];

    div.innerHTML = `
        <div class="card-corner">
            <span>${rankText}</span>
            <span>${suitText}</span>
        </div>
        <div class="card-center">${suitText}</div>
        <div class="card-corner bottom">
            <span>${rankText}</span>
            <span>${suitText}</span>
        </div>
    `;

    if (selectable) {
        div.addEventListener('click', () => {
            if (!gameActive) return;
            if (selectedIndices.has(index)) {
                selectedIndices.delete(index);
            } else {
                selectedIndices.add(index);
            }
            renderAll();
        });
    }

    return div;
}

function setStatus(msg) {
    statusEl.textContent = msg;
}

// Cập nhật toàn bộ giao diện
function renderAll() {
    for (let i = 0; i < 4; i++) {
        const playerEl = document.getElementById(`player-${i}`);
        const countEl = document.getElementById(`count-${i}`);
        countEl.textContent = `${players[i].length} lá`;

        playerEl.classList.toggle('active', gameActive && currentTurn === i);
        playerEl.classList.toggle('passed', passedPlayers.has(i));

        if (i === 0) {
            const handEl = document.getElementById('hand-0');
            handEl.innerHTML = '';
            players[0].forEach((card, idx) => {
                handEl.appendChild(createCardElement(card, true, idx));
            });
        } else {
            const handBackEl = document.getElementById(`hand-${i}`);
            handBackEl.innerHTML = '';
            const showCount = Math.min(players[i].length, 8);
            for (let k = 0; k < showCount; k++) {
                const back = document.createElement('div');
                back.className = 'card-back';
                handBackEl.appendChild(back);
            }
        }
    }

    // Bài ở giữa bàn
    tableCardsEl.innerHTML = '';
    if (lastPlay) {
        playedByEl.textContent = `${PLAYER_NAMES[lastPlay.player]} vừa đánh:`;
        lastPlay.cards.forEach(card => {
            tableCardsEl.appendChild(createCardElement(card, false));
        });
    } else {
        playedByEl.textContent = gameActive ? 'Bàn trống - Bạn có thể đánh bất kỳ bộ hợp lệ nào' : '';
    }

    // Trạng thái nút bấm của người chơi
    const isMyTurn = gameActive && currentTurn === 0;
    btnPlay.disabled = !isMyTurn;
    btnPass.disabled = !isMyTurn || !lastPlay;
    btnHint.disabled = !isMyTurn;
}