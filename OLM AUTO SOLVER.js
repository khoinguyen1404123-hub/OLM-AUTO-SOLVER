// C. Trắc nghiệm (Fix lỗi bố cục lưới/cột tách rời .qselect & khớp nhầm đáp án)
    const getChoiceRow = (qsel) => {
      // Tìm phần tử bao quanh trực tiếp 1 lựa chọn (tránh lấy cả khung câu hỏi lớn)
      let cur = qsel.parentElement;
      for (let depth = 0; depth < 4 && cur; depth++) {
        const qCount = cur.querySelectorAll ? cur.querySelectorAll('.qselect').length : 0;
        if (qCount === 1) {
          const txt = getOptionSignature(cur);
          if (txt) return cur;
        }
        if (qCount > 1) break;
        cur = cur.parentElement;
      }
      return qsel.closest('li, label, tr, td, .quiz-item, .option-item') || qsel.parentElement || qsel;
    };

    const qselects = queryAllDeep('.qselect').filter(el =>
      isVisible(el) &&
      !el.closest('.drag-item, .tf-row, #olm-v15-panel') &&
      !isInsideSolutionArea(el)
    );

    const qGroups = new Map();
    qselects.forEach(el => {
      const box = el.closest('.quiz-itm, .question-content, .itemx, .card-body, .quiz-list, .question-hold') ||
                  el.getRootNode()?.host ||
                  el.parentElement;
      if (!qGroups.has(box)) qGroups.set(box, []);
      qGroups.get(box).push(el);
    });

    for (const [box, opts] of qGroups.entries()) {
      if (opts.every(o => solvedTracker.has(o)) || opts.some(o => /selected|active|checked/i.test(o.className))) {
        continue;
      }

      const rowEls = opts.map(o => getChoiceRow(o));
      const domSigs = opts.map((o, idx) => {
        const sigRow = getOptionSignature(rowEls[idx]);
        if (sigRow) return sigRow;
        const sigSelf = getOptionSignature(o);
        if (sigSelf) return sigSelf;
        // Fallback: lấy chữ nằm ngay sau/cạnh nút chọn trong cùng hàng
        const parentRow = o.closest('tr, li, div, label') || rowEls[idx];
        return stripOptionPrefix(katexText(parentRow));
      });

      const qid = findElementQid(opts[0]);
      const stem = getContextStem(opts[0]);

      let bestMcq = null, bestSc = -1;
      bank.forEach(it => {
        if (!it.options?.length && !it.correctIdxs?.length && !it.correctTexts?.length) return;
        const hit = domSigs.reduce((a, dt) => a + Math.max(0, ...(it.options || []).map(ao => similarity(dt, ao))), 0);
        const optScore = it.options?.length ? (hit / Math.max(domSigs.length, it.options.length)) : 0;
        const stemScore = stem ? similarity(stem, it.stem) : 0;
        const qidBonus = (qid && it.qid && String(qid) === String(it.qid)) ? 0.5 : 0;
        const sc = (stem ? (0.65 * optScore + 0.35 * stemScore) : optScore) + qidBonus;
        if (sc > bestSc) { bestSc = sc; bestMcq = it; }
      });

      if (bestMcq) {
        const targetSigs = bestMcq.correctTexts || [];
        const targetIdxs = bestMcq.correctIdxs || [];
        const loopCount = Math.max(targetSigs.length, targetIdxs.length);
        let groupSolved = false;

        for (let k = 0; k < loopCount; k++) {
          const cText = targetSigs[k];
          const cIdx = targetIdxs[k];
          let bestOptIdx = -1, maxSim = 0;

          if (cText) {
            domSigs.forEach((sig, oIdx) => {
              const sim = similarity(sig, cText);
              if (sim > maxSim) { maxSim = sim; bestOptIdx = oIdx; }
            });
          }

          if ((bestOptIdx < 0 || maxSim < 0.75) && cIdx != null) {
            bestOptIdx = opts.findIndex(o => Number(o.getAttribute('ind') ?? o.getAttribute('data-ind')) === Number(cIdx));
            if (bestOptIdx < 0 && Number(cIdx) >= 0 && Number(cIdx) < opts.length) {
              bestOptIdx = Number(cIdx);
            }
          }

          if (bestOptIdx >= 0) {
            const targetQsel = opts[bestOptIdx];
            const targetRow = rowEls[bestOptIdx];
            targetQsel.style.outline = '3px solid #16a34a';
            if (targetRow && targetRow !== targetQsel) targetRow.style.outline = '2px solid #16a34a';

            triggerClick(targetQsel);
            await sleep(80);
            // Nếu click vào .qselect không kích hoạt trạng thái chọn, thử click vào phần tử chứa text/radio của lựa chọn đó
            if (!/selected|active|checked/i.test(targetQsel.className) && targetRow && targetRow !== targetQsel) {
              const clickableInRow = targetRow.querySelector('input[type="radio"], input[type="checkbox"], label, .radio, .checkbox') || targetRow;
              triggerClick(clickableInRow);
            }
            solved++;
            groupSolved = true;
            await sleep(90);
          }
        }
        opts.forEach(o => solvedTracker.add(o));

        if (groupSolved && box) {
          const scope = box.closest('.card, .box-practice, .lesson-practice, .quiz-box') || box.parentElement || box;
          const checkBtn = [...scope.querySelectorAll('button, a, [role=button]')].find(b =>
            isVisible(b) && /kiểm\s*tra\s*đáp\s*án|kiểm\s*tra|check/i.test(clean(b.textContent))
          );
          if (checkBtn && !solvedTracker.has(checkBtn)) {
            await sleep(150);
            triggerClick(checkBtn);
            solvedTracker.add(checkBtn);
          }
        }
      }
    }