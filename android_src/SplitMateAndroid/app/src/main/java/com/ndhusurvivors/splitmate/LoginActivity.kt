package com.ndhusurvivors.splitmate

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.TextView
import org.json.JSONObject

/** Log in or create an account. Skips straight to the groups if a saved login still works. */
class LoginActivity : BaseActivity() {

    private lateinit var serverInput: EditText
    private lateinit var nameInput: EditText
    private lateinit var emailInput: EditText
    private lateinit var passwordInput: EditText
    private lateinit var submitButton: Button
    private lateinit var switchMode: TextView
    private lateinit var progress: ProgressBar
    private var registerMode = false

    override fun onCreate(savedInstanceState: Bundle?) {
        Session.load(this)
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_login)
        title = "SplitMate"

        serverInput = findViewById(R.id.serverInput)
        nameInput = findViewById(R.id.nameInput)
        emailInput = findViewById(R.id.emailInput)
        passwordInput = findViewById(R.id.passwordInput)
        submitButton = findViewById(R.id.submitButton)
        switchMode = findViewById(R.id.switchMode)
        progress = findViewById(R.id.progress)

        serverInput.setText(Api.server)
        if (Session.userEmail.isNotEmpty()) emailInput.setText(Session.userEmail)

        submitButton.setOnClickListener { submit() }
        switchMode.setOnClickListener { setRegisterMode(!registerMode) }

        // Saved login: check that the token still works, then go to the groups
        if (Session.isLoggedIn) {
            setBusy(true)
            runAsync({ Api.me() }) { user ->
                Session.saveLogin(this, Api.token ?: "", user.getInt("id"), user.getString("name"), user.getString("email"))
                openGroups()
            }
        }
    }

    private fun setRegisterMode(on: Boolean) {
        registerMode = on
        nameInput.visibility = if (on) View.VISIBLE else View.GONE
        submitButton.text = if (on) "Create account" else "Log in"
        switchMode.text = if (on) "Already have an account? Log in" else "No account? Create one"
    }

    private fun setBusy(busy: Boolean) {
        progress.visibility = if (busy) View.VISIBLE else View.GONE
        submitButton.isEnabled = !busy
    }

    private fun submit() {
        val server = serverInput.text.toString().trim().ifEmpty { Api.DEFAULT_SERVER }
        val name = nameInput.text.toString().trim()
        val email = emailInput.text.toString().trim()
        val password = passwordInput.text.toString()

        if (registerMode && name.isEmpty()) { toast("Please enter your name"); return }
        if (email.isEmpty() || password.isEmpty()) { toast("Please enter your email and password"); return }

        Session.saveServer(this, server)
        Api.token = null
        setBusy(true)
        runAsync({
            if (registerMode) Api.register(name, email, password)
            Api.login(email, password)
        }) { data: JSONObject ->
            val user = data.getJSONObject("user")
            Session.saveLogin(this, data.getString("token"), user.getInt("id"), user.getString("name"), user.getString("email"))
            openGroups()
        }
    }

    private fun openGroups() {
        startActivity(Intent(this, GroupsActivity::class.java))
        finish()
    }

    override fun onError(e: Exception) {
        setBusy(false)
        if (e is ApiException && e.status == 401 && Api.token != null) {
            // The saved login expired
            Session.clear(this)
            toast("Please log in again")
            return
        }
        super.onError(e)
    }
}
