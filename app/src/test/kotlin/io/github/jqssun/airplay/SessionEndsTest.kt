package io.github.jqssun.airplay

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SessionEndsTest {
    private val senders = MutableStateFlow(0)
    private var ends = 0

    private fun TestScope.watch() {
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) {
            senders.sessionEnds(graceMs = 4_000).collect { ends++ }
        }
    }

    private fun TestScope.wait(ms: Long) {
        advanceTimeBy(ms)
        runCurrent()
    }

    @Test
    fun `no sender ever connected means no session ended`() = runTest {
        watch()
        wait(60_000)
        assertEquals(0, ends)
    }

    @Test
    fun `session ends only once the grace period has passed`() = runTest {
        watch()
        senders.value = 1
        senders.value = 0
        wait(3_999)
        assertEquals(0, ends)
        wait(1)
        assertEquals(1, ends)
    }

    @Test
    fun `reconnecting during the grace period keeps the session alive`() = runTest {
        watch()
        senders.value = 1
        senders.value = 0
        wait(2_000)
        senders.value = 1
        wait(60_000)
        assertEquals(0, ends)
    }

    @Test
    fun `session lasts until the last sender leaves`() = runTest {
        watch()
        senders.value = 1
        senders.value = 2
        senders.value = 1
        wait(60_000)
        assertEquals(0, ends)
        senders.value = 0
        wait(4_000)
        assertEquals(1, ends)
    }

    @Test
    fun `each new session ends on its own`() = runTest {
        watch()
        senders.value = 1
        senders.value = 0
        wait(4_000)
        senders.value = 1
        senders.value = 0
        wait(4_000)
        assertEquals(2, ends)
    }
}
