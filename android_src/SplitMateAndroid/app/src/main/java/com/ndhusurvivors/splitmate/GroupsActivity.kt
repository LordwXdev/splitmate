package com.ndhusurvivors.splitmate

import android.app.AlertDialog
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.view.Menu
import android.view.MenuItem
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray

/** The list of my groups, with my balance in each one. */
class GroupsActivity : BaseActivity() {

    private lateinit var helloText: TextView
    private lateinit var totalText: TextView
    private lateinit var groupList: LinearLayout
    private var loading = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_groups)
        title = "My groups"

        helloText = findViewById(R.id.helloText)
        totalText = findViewById(R.id.totalText)
        groupList = findViewById(R.id.groupList)
        findViewById<Button>(R.id.newGroupButton).setOnClickListener { askNewGroup() }

        helloText.text = "Hi, ${Session.userName}"
        enableAutoRefresh(10)
    }

    override fun onResume() {
        super.onResume()
        load()
    }

    override fun onAutoRefresh() = load()

    private fun load() {
        if (loading) return
        loading = true
        runAsync({ Api.groups() }) { groups ->
            loading = false
            show(groups)
        }
    }

    override fun onError(e: Exception) {
        loading = false
        super.onError(e)
    }

    private fun show(groups: JSONArray) {
        groupList.removeAllViews()
        var owe = 0
        var owed = 0

        if (groups.length() == 0) {
            groupList.addView(TextView(this).apply {
                text = "You are not in any group yet. Tap \"New group\" to make one."
                setTextColor(getColor(R.color.muted))
                setPadding(dp(8), dp(16), dp(8), dp(16))
            })
        }

        for (i in 0 until groups.length()) {
            val g = groups.getJSONObject(i)
            val id = g.getInt("id")
            val name = g.getString("name")
            val balance = g.optInt("myBalance", 0)
            if (balance < 0) owe -= balance else owed += balance

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.card)
                setPadding(dp(16), dp(14), dp(16), dp(14))
                isClickable = true
                setOnClickListener {
                    startActivity(
                        Intent(this@GroupsActivity, GroupActivity::class.java)
                            .putExtra("groupId", id)
                            .putExtra("groupName", name)
                    )
                }
            }
            card.addView(TextView(this).apply {
                text = name
                textSize = 18f
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(getColor(R.color.text))
            })
            card.addView(TextView(this).apply {
                text = "${g.optInt("memberCount")} members"
                setTextColor(getColor(R.color.muted))
            })
            card.addView(TextView(this).apply {
                text = when {
                    balance > 0 -> "You are owed ${money(balance)}"
                    balance < 0 -> "You owe ${money(-balance)}"
                    else -> "You are all settled up"
                }
                setTextColor(
                    getColor(
                        when {
                            balance > 0 -> R.color.owed
                            balance < 0 -> R.color.owes
                            else -> R.color.muted
                        }
                    )
                )
                setPadding(0, dp(6), 0, 0)
            })

            val params = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT
            )
            params.bottomMargin = dp(10)
            groupList.addView(card, params)
        }

        totalText.text = "In total you owe ${money(owe)} and you are owed ${money(owed)}"
    }

    private fun askNewGroup() {
        val input = EditText(this).apply { hint = "Group name, e.g. Apartment 5F" }
        AlertDialog.Builder(this)
            .setTitle("New group")
            .setView(input)
            .setPositiveButton("Create") { _, _ ->
                val name = input.text.toString().trim()
                if (name.isEmpty()) {
                    toast("Please enter a name")
                } else {
                    runAsync({ Api.createGroup(name) }) {
                        toast("Group created")
                        load()
                    }
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    // ---------- menu: refresh and log out ----------

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menu.add(0, MENU_REFRESH, 0, "Refresh")
        menu.add(0, MENU_LOGOUT, 1, "Log out")
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        when (item.itemId) {
            MENU_REFRESH -> load()
            MENU_LOGOUT -> logout()
            else -> return super.onOptionsItemSelected(item)
        }
        return true
    }

    private fun logout() {
        runAsync({
            try { Api.logout() } catch (e: Exception) { /* log out locally anyway */ }
        }) {
            Session.clear(this)
            startActivity(Intent(this, LoginActivity::class.java))
            finish()
        }
    }

    companion object {
        private const val MENU_REFRESH = 1
        private const val MENU_LOGOUT = 2
    }
}
