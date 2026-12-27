package com.ndhusurvivors.splitmate

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.widget.Toast
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Shared code for every screen:
 * - runs network calls on a background thread and returns to the UI thread
 * - goes back to the login screen when the session has expired
 * - optional auto refresh, so changes made in the browser or Electron app show up here
 */
abstract class BaseActivity : Activity() {

    private var alive = true
    private val handler = Handler(Looper.getMainLooper())
    private var refreshMs = 0L
    private val refreshTask = object : Runnable {
        override fun run() {
            onAutoRefresh()
            handler.postDelayed(this, refreshMs)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Api.token == null && Session.userId == 0) Session.load(this)
    }

    /** Runs work() in the background, then onDone(result) on the UI thread. */
    fun <T> runAsync(work: () -> T, onDone: (T) -> Unit) {
        Thread {
            try {
                val result = work()
                runOnUiThread { if (alive) onDone(result) }
            } catch (e: Exception) {
                runOnUiThread { if (alive) handleError(e) }
            }
        }.start()
    }

    private fun handleError(e: Exception) {
        if (e is ApiException && e.status == 401 && this !is LoginActivity) {
            Session.clear(this)
            toast("Please log in again")
            val intent = Intent(this, LoginActivity::class.java)
            intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK
            startActivity(intent)
            finish()
            return
        }
        onError(e)
    }

    /** Called when a background call fails. Screens can override it. */
    open fun onError(e: Exception) {
        toast(e.message ?: "Something went wrong")
    }

    /** Turn on auto refresh for this screen (every [seconds] while it is visible). */
    fun enableAutoRefresh(seconds: Int) {
        refreshMs = seconds * 1000L
    }

    /** What to do on each auto refresh. */
    open fun onAutoRefresh() {}

    override fun onResume() {
        super.onResume()
        if (refreshMs > 0) handler.postDelayed(refreshTask, refreshMs)
    }

    override fun onPause() {
        handler.removeCallbacks(refreshTask)
        super.onPause()
    }

    override fun onDestroy() {
        alive = false
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    fun dp(value: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()
}

/** 1234 -> "NT$1,234" */
fun money(amount: Int): String = String.format(Locale.US, "NT$%,d", amount)

/** Today's date as YYYY-MM-DD */
fun today(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
