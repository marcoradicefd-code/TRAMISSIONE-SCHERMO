package io.github.jqssun.airplay

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.transformLatest

// Maps a sender count to one event per finished session. Senders drop and rejoin
// briefly (e.g. on rotation or a Wi-Fi hiccup), so the end waits out a grace period.
@OptIn(ExperimentalCoroutinesApi::class)
fun Flow<Int>.sessionEnds(graceMs: Long): Flow<Unit> = flow {
    var inSession = false
    emitAll(distinctUntilChanged().transformLatest { senders ->
        if (senders > 0) {
            inSession = true
        } else if (inSession) {
            delay(graceMs)
            inSession = false
            emit(Unit)
        }
    })
}
